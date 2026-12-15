import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import {
  IconArrowLeft,
  IconArrowRight,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconClock,
  IconDeviceFloppy,
  IconDownload,
  IconExternalLink,
  IconFlag,
  IconHeadphones,
  IconInfoCircle,
  IconLoader2,
  IconMicrophone,
  IconMicrophoneOff,
  IconPaperclip,
  IconPencil,
  IconPlayerPause,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconRoute,
  IconSend,
  IconSparkles,
  IconCards,
  IconChartDots3,
  IconVolume,
} from '@tabler/icons-react';
import { AI_REQUEST_TIMEOUT_MS, request, requestFormData, useAction, useLoad } from '../api';
import { formatFileSize } from '../assignment-attachments';
import { convertAudioBlobToWav } from '../audio-wav-encoder';
import { useLearnerAside } from '@/components/shell/learner-fleet-aside';
import {
  ClickableTextWithLookup,
  SelectionTranslateWrapper,
} from '@/components/word-lookup-popover';
import { LoadState, Notice } from '../ui';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import {
  buildHighlightedErrorSegments,
  classifyExamAttachmentKind,
  computeAttemptProgress,
  computeCatProgressSummary,
  computeRubricCriterionPercent,
  formatCountdownSeconds,
  formatExamPaperDisplay,
  formatLearnerSyncCardsLabel,
  getRemainingSeconds,
  groupExamQuestionsBySkill,
  isExamPracticeLookupEnabled,
  parseFocusSkillParam,
  resolveExamAttemptModeLabel,
  resolveExamQuestionTip,
  resolveExamSkillLabel,
  resolveGlobalPaperAttachments,
  resolveQuestionAttachments,
  resolveQuestionStatus,
  resolveQuestionTypeLabel,
  summarizePostSubmitLoop,
  type ExamAttachment,
  type ExamAttemptRunnerData,
  type ExamGradingDetail,
  type ExamQuestion,
  type ExamSkill,
} from './exams-utils';

const SPEAKING_WAVEFORM_BARS = [
  28, 52, 74, 42, 86, 60, 92, 48, 70, 82, 38, 64, 88, 54, 44, 68,
] as const;

interface BrowserSpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult:
    | ((event: {
        resultIndex: number;
        results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }>;
      }) => void)
    | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function ExamSpeakingRecorder({
  attemptId,
  questionId,
  speakingAudioEnabled,
  hasUploadedAudio,
  transcript,
  onTranscriptChange,
  onAudioUploaded,
}: {
  attemptId: string;
  questionId: string;
  speakingAudioEnabled: boolean;
  hasUploadedAudio: boolean;
  transcript: string;
  onTranscriptChange: (next: string) => void;
  onAudioUploaded: (questionId: string) => void;
}) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [localAudioUrl, setLocalAudioUrl] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [uploadedOk, setUploadedOk] = useState(hasUploadedAudio);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const transcriptRef = useRef(transcript);
  transcriptRef.current = transcript;

  useEffect(() => {
    setUploadedOk(hasUploadedAudio);
  }, [hasUploadedAudio, questionId]);

  useEffect(() => {
    if (!recording) return undefined;
    const id = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  useEffect(() => {
    return () => {
      if (localAudioUrl) URL.revokeObjectURL(localAudioUrl);
      mediaRecorderRef.current?.stream.getTracks().forEach((t) => t.stop());
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, [localAudioUrl]);

  async function startRecording() {
    setRecError(null);
    setElapsedSec(0);
    if (localAudioUrl) {
      URL.revokeObjectURL(localAudioUrl);
      setLocalAudioUrl(null);
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognitionLike;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (SpeechRec) {
      try {
        const rec = new SpeechRec();
        rec.lang = 'en-US';
        rec.continuous = true;
        rec.interimResults = false;
        rec.onresult = (event) => {
          let addition = '';
          for (let i = event.resultIndex; i < event.results.length; i += 1) {
            const res = event.results[i];
            if (res && res.isFinal !== false) {
              addition += `${res[0]?.transcript ?? ''} `;
            }
          }
          const cleanAdd = addition.trim();
          if (cleanAdd) {
            const prev = transcriptRef.current.trim();
            onTranscriptChange(prev ? `${prev} ${cleanAdd}` : cleanAdd);
          }
        };
        rec.onerror = () => undefined;
        rec.onend = () => undefined;
        rec.start();
        recognitionRef.current = rec;
      } catch {
        recognitionRef.current = null;
      }
    }

    if (
      typeof navigator !== 'undefined' &&
      navigator.mediaDevices?.getUserMedia &&
      typeof MediaRecorder !== 'undefined'
    ) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        const mr = new MediaRecorder(stream);
        chunksRef.current = [];
        mr.ondataavailable = (ev) => {
          if (ev.data.size > 0) chunksRef.current.push(ev.data);
        };
        mr.onstop = () => {
          stream.getTracks().forEach((t) => t.stop());
          const rawBlob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
          if (rawBlob.size > 0) {
            const url = URL.createObjectURL(rawBlob);
            setLocalAudioUrl(url);
            if (speakingAudioEnabled) {
              setUploading(true);
              void (async () => {
                try {
                  const wavBlob = (await convertAudioBlobToWav(rawBlob, 180)) ?? rawBlob;
                  const form = new FormData();
                  form.append(
                    'file',
                    new File([wavBlob], `speaking-${questionId}.wav`, {
                      type: wavBlob.type || 'audio/wav',
                    }),
                  );
                  await requestFormData(
                    `/exams/attempts/${encodeURIComponent(attemptId)}/speaking-audio/${encodeURIComponent(questionId)}`,
                    form,
                  );
                  setUploadedOk(true);
                  onAudioUploaded(questionId);
                } catch {
                  setRecError(
                    'Không thể tải tệp ghi âm lên máy chủ. Bài vẫn được chấm qua bản ghi lời nói.',
                  );
                } finally {
                  setUploading(false);
                }
              })();
            }
          }
        };
        mr.start();
        mediaRecorderRef.current = mr;
        setRecording(true);
        return;
      } catch {
        setRecError(
          'Trình duyệt chưa cấp quyền micro. Bạn vẫn có thể nhập bản ghi lời nói trực tiếp bên dưới.',
        );
      }
    } else if (recognitionRef.current) {
      setRecording(true);
      return;
    } else {
      setRecError(
        'Thiết bị không hỗ trợ ghi âm trực tiếp. Hãy nhập nội dung câu trả lời nói vào ô bên dưới.',
      );
    }
  }

  function stopRecording() {
    setRecording(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // ignore
    }
    recognitionRef.current = null;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  }

  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-muted/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant={recording ? 'destructive' : 'default'}
            disabled={uploading}
            onClick={() => {
              if (recording) stopRecording();
              else void startRecording();
            }}
          >
            {recording ? (
              <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
            ) : (
              <IconMicrophone data-icon="inline-start" aria-hidden="true" />
            )}
            {recording ? 'Dừng ghi âm' : 'Ghi âm & chuyển thành chữ'}
          </Button>
          <span className="text-xs font-semibold text-muted-foreground tabular-nums">
            {formatCountdownSeconds(elapsedSec)}
          </span>
        </div>
        <Badge variant={speakingAudioEnabled ? 'default' : 'secondary'}>
          {speakingAudioEnabled
            ? uploadedOk
              ? 'Đã tải audio · Chấm phát âm từ audio'
              : 'Chấm phát âm từ audio'
            : 'Chấm nội dung & ngữ pháp qua bản ghi lời nói'}
        </Badge>
      </div>

      <div
        className="flex h-8 items-center gap-1 rounded-lg bg-background/70 px-3"
        aria-hidden="true"
      >
        {SPEAKING_WAVEFORM_BARS.map((heightPct, idx) => (
          <span
            key={idx}
            className={cn(
              'flex-1 rounded-full transition-[height,background-color] duration-150 ease-out',
              recording ? 'motion-safe:animate-pulse bg-primary' : 'bg-muted-foreground/25',
            )}
            style={{
              height: `${recording ? heightPct : Math.max(18, Math.round(heightPct * 0.45))}%`,
            }}
          />
        ))}
      </div>

      {localAudioUrl && <audio controls src={localAudioUrl} className="w-full" />}
      {uploading && (
        <p className="m-0 text-xs text-muted-foreground">Đang tải bản ghi WAV lên máy chủ…</p>
      )}
      {recError && (
        <p className="m-0 flex items-center gap-1.5 text-xs text-destructive">
          <IconMicrophoneOff size={14} aria-hidden="true" />
          <span>{recError}</span>
        </p>
      )}
    </div>
  );
}

function RubricFeedbackBlock({
  userAnswer,
  detail,
}: {
  userAnswer: string;
  detail: ExamGradingDetail;
}) {
  const fallbackAi = !detail.needs_manual ? detail.ai_suggestion : null;
  const criteria =
    detail.criterion_scores && detail.criterion_scores.length > 0
      ? detail.criterion_scores
      : (fallbackAi?.criterion_scores ?? []);
  const errors =
    detail.highlighted_errors && detail.highlighted_errors.length > 0
      ? detail.highlighted_errors
      : (fallbackAi?.highlighted_errors ?? []);
  const strengths =
    detail.strengths && detail.strengths.length > 0
      ? detail.strengths
      : (fallbackAi?.strengths ?? []);
  const improvements =
    detail.improvements && detail.improvements.length > 0
      ? detail.improvements
      : (fallbackAi?.improvements ?? []);
  const suggestedBand = detail.suggested_band ?? fallbackAi?.suggested_band ?? null;
  const gradingMode = detail.grading_mode ?? fallbackAi?.grading_mode;
  const segments = buildHighlightedErrorSegments(userAnswer, errors);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/25 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-foreground">Chi tiết đánh giá Rubric AI</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {suggestedBand !== null && (
            <Badge variant="default" className="tabular-nums">
              Band ước tính: {suggestedBand}
            </Badge>
          )}
          {gradingMode === 'ai_partial_rubric' && (
            <Badge variant="secondary">Chấm nội dung & ngữ pháp qua bản ghi lời nói</Badge>
          )}
        </div>
      </div>

      {errors.length > 0 && userAnswer && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
          <span className="text-xs font-medium text-muted-foreground">
            Bài làm có đánh dấu lỗi cần sửa:
          </span>
          <p className="m-0 whitespace-pre-wrap text-sm leading-relaxed text-foreground">
            {segments.map((seg, idx) =>
              seg.error ? (
                <mark
                  key={idx}
                  title={`${seg.error.correction}: ${seg.error.explanation}`}
                  className="learner-err-span rounded-sm bg-destructive/15 px-1 py-0.5 text-foreground underline decoration-destructive decoration-wavy underline-offset-2"
                >
                  {seg.text}
                </mark>
              ) : (
                <span key={idx}>{seg.text}</span>
              ),
            )}
          </p>
          <ul className="m-0 flex flex-col gap-1.5 pl-4 text-xs">
            {errors.map((err, idx) => (
              <li key={idx} className="text-muted-foreground">
                <span className="line-through text-destructive">{err.quote}</span>
                {' → '}
                <strong className="text-primary">{err.correction}</strong>
                {err.explanation ? ` (${err.explanation})` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {criteria.length > 0 && (
        <div className="grid gap-2.5 sm:grid-cols-2">
          {criteria.map((c) => {
            const pct = computeRubricCriterionPercent(c.score, c.max_score);
            return (
              <div
                key={c.criterion_code}
                className="flex flex-col gap-1.5 rounded-lg border border-border bg-card p-3"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <strong className="text-foreground">{c.title}</strong>
                  <span className="font-semibold text-primary tabular-nums">
                    {c.score}/{c.max_score} ({pct}%)
                  </span>
                </div>
                <Progress value={pct} className="h-1.5" />
                <p className="m-0 text-xs text-muted-foreground">{c.rationale}</p>
              </div>
            );
          })}
        </div>
      )}

      {(strengths.length > 0 || improvements.length > 0) && (
        <div className="grid gap-2.5 sm:grid-cols-2 text-xs">
          {strengths.length > 0 && (
            <div className="rounded-lg border border-border bg-card p-3">
              <p className="m-0 mb-1 font-semibold text-primary">Điểm mạnh</p>
              <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                {strengths.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}
          {improvements.length > 0 && (
            <div className="rounded-lg border border-border bg-card p-3">
              <p className="m-0 mb-1 font-semibold text-foreground">Cần cải thiện</p>
              <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                {improvements.map((s, idx) => (
                  <li key={idx}>{s}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const WAVEFORM_BARS = [
  24, 38, 52, 32, 64, 48, 76, 40, 88, 60, 44, 70, 92, 54, 36, 78, 62, 46, 84, 50, 34, 68, 90, 56,
  42, 74, 48, 30, 62, 40, 26, 44,
] as const;

function SkillIcon({ skill, size = 16 }: { skill: ExamSkill; size?: number }) {
  if (skill === 'listening') return <IconHeadphones size={size} aria-hidden="true" />;
  if (skill === 'speaking') return <IconMicrophone size={size} aria-hidden="true" />;
  if (skill === 'writing') return <IconPencil size={size} aria-hidden="true" />;
  return <IconBook size={size} aria-hidden="true" />;
}

function ExamWaveformAudioPlayer({ attachment }: { attachment: ExamAttachment }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState<number>(1);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [attachment.id]);

  function togglePlay() {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().then(
        () => setPlaying(true),
        () => setPlaying(false),
      );
    } else {
      el.pause();
      setPlaying(false);
    }
  }

  function cycleRate() {
    const next = rate === 1 ? 1.25 : rate === 1.25 ? 0.75 : 1;
    setRate(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  }

  function seekToPercent(percent: number) {
    const el = audioRef.current;
    if (!el || !duration || !Number.isFinite(duration)) return;
    const clamped = Math.min(100, Math.max(0, percent));
    el.currentTime = (clamped / 100) * duration;
    setCurrentTime(el.currentTime);
  }

  const ratio = duration > 0 ? Math.min(1, Math.max(0, currentTime / duration)) : 0;

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-border bg-muted/30 px-4 py-3">
      <audio
        ref={audioRef}
        preload="metadata"
        src={attachment.content_url}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => setPlaying(false)}
      />
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={playing ? 'Tạm dừng đoạn nghe' : 'Phát đoạn nghe'}
          className="inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-primary text-primary-foreground shadow-xs transition-transform active:scale-[0.98]"
        >
          {playing ? (
            <IconPlayerPause size={18} aria-hidden="true" />
          ) : (
            <IconPlayerPlay size={18} aria-hidden="true" />
          )}
        </button>

        <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
          {formatCountdownSeconds(currentTime)} / {formatCountdownSeconds(duration)}
        </span>

        <div className="relative flex min-h-11 flex-1 items-center rounded-lg focus-within:ring-2 focus-within:ring-ring">
          <div className="flex h-9 w-full items-center gap-1" aria-hidden="true">
            {WAVEFORM_BARS.map((heightPct, idx) => {
              const played = idx / WAVEFORM_BARS.length <= ratio;
              return (
                <span key={idx} className="flex h-full flex-1 items-center justify-center">
                  <span
                    className={cn(
                      'w-full max-w-[4px] rounded-full transition-colors',
                      played ? 'bg-primary' : 'bg-muted-foreground/30',
                    )}
                    style={{ height: `${heightPct}%` }}
                  />
                </span>
              );
            })}
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(ratio * 100)}
            disabled={!duration}
            onChange={(e) => seekToPercent(Number(e.target.value))}
            aria-label="Thanh tiến trình âm thanh"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
          />
        </div>

        <button
          type="button"
          onClick={cycleRate}
          title="Đổi tốc độ phát"
          className="inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-full border border-border bg-card px-3 text-xs font-semibold text-foreground tabular-nums transition-colors hover:bg-muted"
        >
          <IconVolume size={14} className="text-muted-foreground" aria-hidden="true" />
          <span>{rate.toFixed(rate === 1.25 ? 2 : 1)}×</span>
        </button>
      </div>
    </div>
  );
}

function ExamAttachmentsPanel({ attachments }: { attachments: readonly ExamAttachment[] }) {
  const newTabHintId = useId();
  if (attachments.length === 0) return null;
  return (
    <Card className="border-border bg-card shadow-xs">
      <span id={newTabHintId} className="sr-only">
        Mở trong thẻ mới
      </span>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm">
          <IconPaperclip size={16} aria-hidden="true" className="text-muted-foreground" />
          <span>Tài liệu đính kèm ({attachments.length})</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {attachments.map((att) => {
          const kind = classifyExamAttachmentKind(att.mime_type);
          return (
            <div
              key={att.id}
              className="flex flex-col gap-2.5 rounded-xl border border-border/80 bg-muted/25 p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {att.file_name}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {formatFileSize(att.size_bytes)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={att.content_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      Mở xem
                    </a>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={att.download_url} download={att.file_name}>
                      <IconDownload data-icon="inline-start" aria-hidden="true" />
                      Tải xuống
                    </a>
                  </Button>
                </div>
              </div>
              {kind === 'audio' && (
                <audio controls preload="metadata" src={att.content_url} className="w-full" />
              )}
              {kind === 'image' && (
                <img
                  src={att.content_url}
                  alt={att.file_name}
                  className="max-h-80 w-auto rounded-lg border border-border object-contain"
                />
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}

function QuestionAttachmentsBlock({ attachments }: { attachments: readonly ExamAttachment[] }) {
  const newTabHintId = useId();
  if (attachments.length === 0) return null;
  return (
    <div className="flex flex-col gap-2.5">
      <span id={newTabHintId} className="sr-only">
        Mở trong thẻ mới
      </span>
      {attachments.map((att) => {
        const kind = classifyExamAttachmentKind(att.mime_type);
        return (
          <div
            key={att.id}
            className="flex flex-col gap-2 rounded-xl border border-border/80 bg-muted/25 p-3"
          >
            {kind === 'audio' && (
              <audio controls preload="metadata" src={att.content_url} className="w-full" />
            )}
            {kind === 'image' && (
              <>
                <img
                  src={att.content_url}
                  alt={att.file_name}
                  className="max-h-96 w-auto rounded-lg border border-border object-contain"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted-foreground">{att.file_name}</span>
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={att.content_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      Mở ảnh lớn
                    </a>
                  </Button>
                </div>
              </>
            )}
            {kind !== 'audio' && kind !== 'image' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="truncate text-sm font-medium text-foreground">
                    {att.file_name}
                  </span>
                  <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                    {formatFileSize(att.size_bytes)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <Button asChild variant="outline" size="sm">
                    <a
                      href={att.content_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-describedby={newTabHintId}
                    >
                      <IconExternalLink data-icon="inline-start" aria-hidden="true" />
                      Mở xem
                    </a>
                  </Button>
                  <Button asChild variant="outline" size="sm">
                    <a href={att.download_url} download={att.file_name}>
                      <IconDownload data-icon="inline-start" aria-hidden="true" />
                      Tải xuống
                    </a>
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ExamRunner() {
  const { attemptId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const aside = useLearnerAside();
  const action = useAction();
  const requestedFocusSkill = parseFocusSkillParam(searchParams.get('ky-nang'));

  const { result, reload } = useLoad(`exam-runner:${attemptId ?? ''}`, (signal) =>
    request<ExamAttemptRunnerData>(`/exams/attempts/${attemptId ?? ''}`, { signal }),
  );

  const [overrideData, setOverrideData] = useState<ExamAttemptRunnerData | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [uploadedAudioQuestionIds, setUploadedAudioQuestionIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [flagged, setFlagged] = useState<Set<string>>(() => new Set());
  const [currentIndex, setCurrentIndex] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [collapsedSections, setCollapsedSections] = useState<ReadonlySet<ExamSkill>>(
    () => new Set(),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState<'submit' | 'finish_cat' | null>(null);
  const autoSubmittedRef = useRef(false);
  const initializedRef = useRef<string | null>(null);

  useEffect(() => {
    setOverrideData(null);
  }, [attemptId]);

  const runnerData = overrideData ?? (result.state === 'ready' ? result.data : null);

  const runnerQuestions = runnerData?.questions;
  const runnerDuration = runnerData?.paper.duration_minutes ?? 20;
  const sections = useMemo(
    () => groupExamQuestionsBySkill(runnerQuestions ?? [], runnerDuration),
    [runnerDuration, runnerQuestions],
  );
  const orderedGlobalIndices = useMemo(
    () => sections.flatMap((sec) => sec.items.map((item) => item.globalIndex)),
    [sections],
  );

  useEffect(() => {
    if (!runnerData) return;
    if (initializedRef.current !== runnerData.attempt.id) {
      initializedRef.current = runnerData.attempt.id;
      setAnswers(runnerData.attempt.answers ?? {});
      const targetSection = requestedFocusSkill
        ? sections.find((sec) => sec.skill === requestedFocusSkill)
        : undefined;
      setCurrentIndex(targetSection?.items[0]?.globalIndex ?? orderedGlobalIndices[0] ?? 0);
      autoSubmittedRef.current = false;
    }
  }, [orderedGlobalIndices, requestedFocusSkill, runnerData, sections]);

  useEffect(() => {
    if (
      !runnerData ||
      runnerData.attempt.status !== 'in_progress' ||
      !runnerData.attempt.expires_at ||
      submittingAction !== null
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [runnerData, submittingAction]);

  const remainingSeconds = runnerData?.attempt.expires_at
    ? getRemainingSeconds(runnerData.attempt.expires_at, nowMs)
    : null;

  useEffect(() => {
    if (
      !runnerData ||
      runnerData.attempt.status !== 'in_progress' ||
      remainingSeconds !== 0 ||
      autoSubmittedRef.current ||
      action.busy
    ) {
      return;
    }
    autoSubmittedRef.current = true;
    setSubmittingAction('submit');
    void action.run(async () => {
      try {
        const submitted = await action.send<ExamAttemptRunnerData>(
          `/exams/attempts/${runnerData.attempt.id}/submit`,
          {
            method: 'POST',
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
            body: { answers },
          },
        );
        setOverrideData(submitted);
      } finally {
        setSubmittingAction(null);
      }
    });
  }, [action, answers, remainingSeconds, runnerData]);

  if (!runnerData) {
    return (
      <LoadState
        {...(result.state === 'error' && {
          message: result.message,
          retry: reload,
        })}
      />
    );
  }

  const { attempt, paper, questions, attachments = [] } = runnerData;
  const paperDisplay = formatExamPaperDisplay(paper.title, paper.summary);
  const practiceLookupEnabled = isExamPracticeLookupEnabled(attempt.attempt_mode);
  const adaptiveSummary = attempt.adaptive_summary ?? null;
  const catProgress = adaptiveSummary ? computeCatProgressSummary(adaptiveSummary) : null;
  const isFinished =
    attempt.status === 'submitted' || attempt.status === 'graded' || attempt.status === 'expired';
  const isAdaptiveInProgress =
    attempt.attempt_mode === 'adaptive' && !isFinished && Boolean(adaptiveSummary);
  const activeQuestion: ExamQuestion | undefined = isAdaptiveInProgress
    ? (questions.find((q) => q.id === adaptiveSummary?.current_question_id) ??
      questions[questions.length - 1])
    : questions[currentIndex];
  const globalPaperAttachments = resolveGlobalPaperAttachments(questions, attachments);
  const progress = computeAttemptProgress(
    questions.map((q) => q.id),
    answers,
  );
  const details = attempt.grading_details ?? {};

  const wrongQuestionsCount = questions.filter((q) => {
    const d = details[q.id];
    return d && d.is_correct === false && d.needs_manual === false;
  }).length;

  function setAnswer(questionId: string, val: string) {
    setAnswers((prev) => ({ ...prev, [questionId]: val }));
  }

  function toggleFlag(questionId: string) {
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(questionId)) next.delete(questionId);
      else next.add(questionId);
      return next;
    });
  }

  function handleSubmit() {
    setSubmittingAction('submit');
    void action.run(async () => {
      try {
        const submitted = await action.send<ExamAttemptRunnerData>(
          `/exams/attempts/${attempt.id}/submit`,
          {
            method: 'POST',
            timeoutMs: AI_REQUEST_TIMEOUT_MS,
            body: { answers },
          },
        );
        setOverrideData(submitted);
      } finally {
        setSubmittingAction(null);
      }
    });
  }

  function handleRetryWrong() {
    void action.run(async () => {
      const started = await action.send<ExamAttemptRunnerData>(
        `/exams/papers/${paper.id}/attempts`,
        {
          method: 'POST',
          body: {
            enrollment_id: attempt.enrollment_id,
            attempt_mode: 'retry_wrong',
          },
        },
      );
      void navigate(`/student/de-thi/lam-bai/${started.attempt.id}`);
    });
  }

  function handleSaveDraft() {
    setSavedNotice(null);
    void action.run(async () => {
      await action.send(`/exams/attempts/${attempt.id}/answers`, {
        method: 'PATCH',
        body: { answers },
      });
      setSavedNotice('Đã lưu nháp bài làm');
    });
  }

  function handleSubmitAdaptiveAnswer() {
    if (!activeQuestion) return;
    const answerText = (answers[activeQuestion.id] ?? '').trim();
    if (!answerText) return;
    setSavedNotice(null);
    void action.run(async () => {
      const next = await action.send<ExamAttemptRunnerData>(
        `/exams/adaptive/${attempt.id}/answer`,
        {
          method: 'POST',
          body: {
            question_id: activeQuestion.id,
            answer: answerText,
          },
        },
      );
      setOverrideData(next);
      setAnswers(next.attempt.answers ?? {});
      if (next.attempt.adaptive_summary?.current_question_id) {
        const nextIdx = next.questions.findIndex(
          (q) => q.id === next.attempt.adaptive_summary?.current_question_id,
        );
        if (nextIdx >= 0) setCurrentIndex(nextIdx);
      }
    });
  }

  function handleFinishAdaptiveEarly() {
    setSavedNotice(null);
    setSubmittingAction('finish_cat');
    void action.run(async () => {
      try {
        const finished = await action.send<ExamAttemptRunnerData>(
          `/exams/adaptive/${attempt.id}/finish`,
          {
            method: 'POST',
            body: {},
          },
        );
        setOverrideData(finished);
        setAnswers(finished.attempt.answers ?? {});
      } finally {
        setSubmittingAction(null);
      }
    });
  }

  function toggleSectionCollapse(skill: ExamSkill) {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(skill)) next.delete(skill);
      else next.add(skill);
      return next;
    });
  }

  const errorBanner = action.error || undefined;

  if (isFinished) {
    const syncLoop = attempt.post_submit_summary
      ? summarizePostSubmitLoop(attempt.post_submit_summary)
      : null;

    return (
      <div className="flex flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <Button asChild variant="outline" size="sm">
            <Link to={`/student/de-thi?ho-so=${encodeURIComponent(attempt.enrollment_id)}`}>
              <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
              Về danh sách đề
            </Link>
          </Button>
          <Badge variant="outline">{resolveExamAttemptModeLabel(attempt.attempt_mode)}</Badge>
        </div>

        <Card className="border-border bg-card shadow-xs">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="m-0 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                    {attempt.attempt_mode === 'adaptive' && adaptiveSummary
                      ? `Kiểm tra thích ứng (${adaptiveSummary.target_track.toUpperCase()})`
                      : paperDisplay.title}
                  </h1>
                  {paper.learning_package && (
                    <Badge
                      variant={
                        paper.learning_package.provenance === 'retrieved' ? 'default' : 'secondary'
                      }
                    >
                      {paper.learning_package.provenance === 'retrieved'
                        ? 'Kho đề chuẩn hóa'
                        : paper.learning_package.provenance === 'hybrid'
                          ? `Kết hợp kho chuẩn (${paper.learning_package.retrieved_count}) + AI (${paper.learning_package.generated_count})`
                          : 'AI biên soạn'}
                    </Badge>
                  )}
                </div>
                {paper.learning_package?.validation.summary && (
                  <p className="m-0 text-xs text-muted-foreground">
                    {paper.learning_package.validation.summary}
                  </p>
                )}
                <p className="m-0 text-sm text-muted-foreground">
                  {attempt.needs_teacher_review
                    ? 'Phần trắc nghiệm đã tự động chấm. Phần tự luận đang chờ giảng viên duyệt điểm.'
                    : attempt.passed
                      ? `Đạt yêu cầu (≥ ${paper.pass_percent}%).`
                      : `Chưa đạt ngưỡng ${paper.pass_percent}%. Bạn có thể ôn lại các câu sai ngay.`}
                </p>
              </div>
              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-semibold text-foreground tabular-nums">
                  {attempt.percent_score}%
                </span>
                <span className="text-sm text-muted-foreground">
                  ({attempt.total_score}/{attempt.max_score} điểm)
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {syncLoop && (
              <div
                className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs"
                role="region"
                aria-label="Vòng lặp đồng bộ sau bài thi"
              >
                <span className="font-semibold text-foreground">Đã đồng bộ sau bài thi:</span>
                <Button asChild variant="outline" size="sm">
                  <Link
                    to={`/student/on-tap?ho-so=${encodeURIComponent(attempt.enrollment_id)}&nguon=exam_error`}
                  >
                    <IconCards data-icon="inline-start" aria-hidden="true" />
                    {formatLearnerSyncCardsLabel(
                      attempt.post_submit_summary?.fsrs_cards_created ?? 0,
                    )}
                  </Link>
                </Button>
                {syncLoop.kgSynced && (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      to={`/student/nang-luc?ho-so=${encodeURIComponent(attempt.enrollment_id)}`}
                    >
                      <IconChartDots3 data-icon="inline-start" aria-hidden="true" />
                      Hồ sơ năng lực đã cập nhật
                    </Link>
                  </Button>
                )}
                {syncLoop.pceSynced && (
                  <Button asChild variant="outline" size="sm">
                    <Link
                      to={`/student/lo-trinh?ho-so=${encodeURIComponent(attempt.enrollment_id)}`}
                    >
                      <IconRoute data-icon="inline-start" aria-hidden="true" />
                      Lộ trình học đã cập nhật
                    </Link>
                  </Button>
                )}
              </div>
            )}

            {catProgress && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs">
                <Badge variant="default">
                  CEFR ước lượng (Thích ứng): {catProgress.estimatedCefr}
                </Badge>
                <Badge variant="outline">Độ tin cậy: {catProgress.confidencePercent}%</Badge>
                <span className="text-muted-foreground">
                  Đã hoàn thành {catProgress.answeredCount} câu thích ứng
                </span>
                {catProgress.cefrTrail.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    {catProgress.cefrTrail.map((stepItem, i) => (
                      <span
                        key={stepItem.questionId + '-' + i}
                        className={cn(
                          'rounded px-1.5 py-0.5 text-[11px] font-semibold',
                          stepItem.isCorrect
                            ? 'bg-primary/15 text-primary'
                            : 'bg-destructive/15 text-destructive',
                        )}
                      >
                        {stepItem.cefr}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => {
                  aside?.openCoachWithContext({
                    entity: {
                      entityType: 'exam_attempt',
                      entityId: attempt.id,
                      label: `Đề ${paper.exam_track.toUpperCase()} ${paper.cefr_level}: ${paper.title}`,
                    },
                    prompt:
                      'Hãy chữa chi tiết các câu sai và nhận xét bài tự luận trong bài thi này giúp mình nhé.',
                  });
                }}
              >
                <IconSparkles data-icon="inline-start" aria-hidden="true" />
                Xem giải thích chi tiết
              </Button>
              {wrongQuestionsCount > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  disabled={action.busy}
                  onClick={handleRetryWrong}
                >
                  <IconRefresh data-icon="inline-start" aria-hidden="true" />
                  Ôn lại {wrongQuestionsCount} câu sai
                </Button>
              )}
              <Button asChild variant="outline">
                <Link
                  to={`/student/de-thi?ho-so=${encodeURIComponent(attempt.enrollment_id)}&tab=bank`}
                >
                  Chọn đề khác
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>

        {attempt.teacher_feedback && (
          <Alert>
            <AlertTitle>Nhận xét của giảng viên</AlertTitle>
            <AlertDescription>{attempt.teacher_feedback}</AlertDescription>
          </Alert>
        )}

        <ExamAttachmentsPanel attachments={globalPaperAttachments} />

        <div className="flex flex-col gap-4">
          {questions.map((q, idx) => {
            const d = details[q.id];
            const userAnswer = answers[q.id] ?? '';
            const qAttachments = resolveQuestionAttachments(q, attachments);
            return (
              <Card key={q.id} className="border-border bg-card shadow-xs">
                <CardHeader className="flex-col items-stretch gap-2">
                  <div className="flex w-full flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">Câu {idx + 1}</Badge>
                      <Badge variant="outline">{resolveExamSkillLabel(q.skill)}</Badge>
                    </div>
                    <Badge
                      variant={
                        d?.needs_manual ? 'outline' : d?.is_correct ? 'default' : 'destructive'
                      }
                    >
                      {d?.needs_manual
                        ? `Chờ chấm (/${q.points}đ)`
                        : `${d?.awarded_points ?? 0}/${q.points} điểm`}
                    </Badge>
                  </div>
                  <CardTitle className="w-full whitespace-pre-line pt-1 text-left text-base">
                    {practiceLookupEnabled ? (
                      <SelectionTranslateWrapper
                        enabled={true}
                        enrollmentId={attempt.enrollment_id}
                        skill={q.skill}
                        sourceLabel={paperDisplay.title}
                      >
                        <ClickableTextWithLookup
                          text={q.prompt}
                          enrollmentId={attempt.enrollment_id}
                          skill={q.skill}
                          sourceLabel={paperDisplay.title}
                        />
                      </SelectionTranslateWrapper>
                    ) : (
                      q.prompt
                    )}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-2 text-sm">
                  <QuestionAttachmentsBlock attachments={qAttachments} />
                  {q.passage && (
                    <div className="whitespace-pre-wrap rounded-lg bg-muted/60 p-3 text-muted-foreground">
                      {practiceLookupEnabled ? (
                        <SelectionTranslateWrapper
                          enabled={true}
                          enrollmentId={attempt.enrollment_id}
                          skill={q.skill}
                          sourceLabel={paperDisplay.title}
                        >
                          <ClickableTextWithLookup
                            text={q.passage}
                            enrollmentId={attempt.enrollment_id}
                            skill={q.skill}
                            sourceLabel={paperDisplay.title}
                          />
                        </SelectionTranslateWrapper>
                      ) : (
                        q.passage
                      )}
                    </div>
                  )}
                  <p className="m-0">
                    <span className="text-muted-foreground">Câu trả lời của bạn: </span>
                    <strong className="text-foreground">{userAnswer || '(Để trống)'}</strong>
                  </p>
                  {q.correct_answer && (
                    <p className="m-0">
                      <span className="text-muted-foreground">Đáp án chuẩn: </span>
                      <strong className="text-primary">{q.correct_answer}</strong>
                    </p>
                  )}
                  {q.explanation && (
                    <Alert>
                      <AlertTitle>Giải thích</AlertTitle>
                      <AlertDescription>{q.explanation}</AlertDescription>
                    </Alert>
                  )}
                  {q.transcript && (
                    <Alert>
                      <AlertTitle>Transcript bài nghe</AlertTitle>
                      <AlertDescription className="whitespace-pre-wrap">
                        {practiceLookupEnabled ? (
                          <SelectionTranslateWrapper
                            enabled={true}
                            enrollmentId={attempt.enrollment_id}
                            skill={q.skill}
                            sourceLabel={paperDisplay.title}
                          >
                            <ClickableTextWithLookup
                              text={q.transcript}
                              enrollmentId={attempt.enrollment_id}
                              skill={q.skill}
                              sourceLabel={paperDisplay.title}
                            />
                          </SelectionTranslateWrapper>
                        ) : (
                          q.transcript
                        )}
                      </AlertDescription>
                    </Alert>
                  )}
                  {q.rubric && q.rubric.criteria.length > 0 && (
                    <div className="rounded-lg border border-border bg-muted/40 p-3 text-xs">
                      <p className="m-0 mb-1.5 font-semibold text-foreground">
                        Tiêu chí chấm điểm (Rubric)
                      </p>
                      <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                        {q.rubric.criteria.map((c) => (
                          <li key={c.code}>
                            <strong className="text-foreground">{c.title}</strong> ({c.max_points}
                            đ): {c.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {q.rubric?.sample_answer && (
                    <Alert>
                      <AlertTitle>Bài mẫu tham khảo (Rubric)</AlertTitle>
                      <AlertDescription className="whitespace-pre-wrap">
                        {q.rubric.sample_answer}
                      </AlertDescription>
                    </Alert>
                  )}
                  {d?.comment && (
                    <Alert>
                      <AlertTitle>Đánh giá câu tự luận</AlertTitle>
                      <AlertDescription>{d.comment}</AlertDescription>
                    </Alert>
                  )}
                  {d &&
                    ((d.criterion_scores && d.criterion_scores.length > 0) ||
                      (d.highlighted_errors && d.highlighted_errors.length > 0) ||
                      (d.strengths && d.strengths.length > 0) ||
                      (!d.needs_manual &&
                        Boolean(
                          d.ai_suggestion &&
                          (d.ai_suggestion.criterion_scores.length > 0 ||
                            d.ai_suggestion.highlighted_errors.length > 0 ||
                            d.ai_suggestion.strengths.length > 0),
                        ))) && <RubricFeedbackBlock userAnswer={userAnswer} detail={d} />}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>
    );
  }

  const effectiveIndex = isAdaptiveInProgress
    ? Math.max(
        0,
        questions.findIndex((q) => q.id === activeQuestion?.id),
      )
    : currentIndex;
  const activeOrderPos = Math.max(0, orderedGlobalIndices.indexOf(effectiveIndex));
  const activeSection =
    sections.find((sec) => sec.items.some((it) => it.globalIndex === effectiveIndex)) ??
    sections[0];
  const activeSectionItem = activeSection?.items.find((it) => it.globalIndex === effectiveIndex);
  const activeQuestionAttachments = activeQuestion
    ? resolveQuestionAttachments(activeQuestion, attachments)
    : [];
  const activeAudioAttachments = activeQuestionAttachments.filter(
    (att) => classifyExamAttachmentKind(att.mime_type) === 'audio',
  );
  const activeOtherAttachments = activeQuestionAttachments.filter(
    (att) => classifyExamAttachmentKind(att.mime_type) !== 'audio',
  );
  const totalDurationSeconds = Math.max(60, paper.duration_minutes * 60);
  const timerPercent =
    remainingSeconds !== null
      ? Math.min(100, Math.max(0, Math.round((remainingSeconds / totalDurationSeconds) * 100)))
      : 100;
  const provenanceHeaderText =
    paper.learning_package?.provenance === 'retrieved'
      ? 'Đề chuẩn hóa từ kho đề FluentDuo'
      : paper.learning_package?.provenance === 'hybrid'
        ? `Đề kết hợp kho chuẩn (${paper.learning_package.retrieved_count}) + AI (${paper.learning_package.generated_count})`
        : paper.source_type === 'ai'
          ? 'Đề luyện tập tạo mới'
          : 'Đề luyện tập FluentDuo';

  function goPrevQuestion() {
    const prevIdx = orderedGlobalIndices[activeOrderPos - 1];
    if (prevIdx !== undefined) setCurrentIndex(prevIdx);
  }

  function goNextQuestion() {
    const nextIdx = orderedGlobalIndices[activeOrderPos + 1];
    if (nextIdx !== undefined) setCurrentIndex(nextIdx);
  }

  return (
    <div className="flex flex-col gap-5">
      {/* Header matching mockup */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button asChild variant="ghost" size="icon" className="mt-0.5 shrink-0 rounded-full">
            <Link
              to={`/student/de-thi?ho-so=${encodeURIComponent(attempt.enrollment_id)}`}
              aria-label="Thoát về danh sách đề"
            >
              <IconArrowLeft aria-hidden="true" />
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="m-0 text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {isAdaptiveInProgress && adaptiveSummary
                  ? `Kiểm tra thích ứng (${adaptiveSummary.target_track.toUpperCase()})`
                  : paperDisplay.title}
              </h1>
              <Badge variant="secondary">
                {isAdaptiveInProgress && catProgress
                  ? `Ước lượng ${catProgress.estimatedCefr}`
                  : paper.cefr_level}
              </Badge>
              <Badge variant="outline">{resolveExamAttemptModeLabel(attempt.attempt_mode)}</Badge>
            </div>
            <p className="m-0 mt-1 text-xs text-muted-foreground sm:text-sm">
              {isAdaptiveInProgress && adaptiveSummary
                ? `Kiểm tra thích ứng theo trình độ thực tế · Tối đa ${adaptiveSummary.max_items} câu`
                : `${provenanceHeaderText} · ${questions.length} câu · ~${paper.duration_minutes} phút`}
            </p>
          </div>
        </div>
        {savedNotice && <Badge variant="outline">{savedNotice}</Badge>}
      </div>

      {errorBanner && <Notice error>{errorBanner}</Notice>}

      {submittingAction && (
        <Alert role="status" aria-live="polite">
          <IconLoader2 className="size-4 animate-spin" aria-hidden="true" />
          <AlertTitle>
            {submittingAction === 'finish_cat'
              ? 'Đang chốt trình độ ước lượng…'
              : 'Đang nộp & chấm bài…'}
          </AlertTitle>
          <AlertDescription>
            Hệ thống đang chấm điểm tự động và đồng bộ thẻ ôn tập. Vui lòng giữ trang mở.
          </AlertDescription>
        </Alert>
      )}

      {isAdaptiveInProgress && catProgress && (
        <div className="flex flex-col gap-3 rounded-2xl border border-primary/30 bg-card p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">CEFR ước lượng: {catProgress.estimatedCefr}</Badge>
              <Badge variant="outline">Độ tin cậy: {catProgress.confidencePercent}%</Badge>
            </div>
            <span className="text-xs font-medium text-muted-foreground">
              {catProgress.statusLabel}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-[11px] text-muted-foreground">
              <span>Độ ổn định ước lượng trình độ</span>
              <span className="tabular-nums">{catProgress.confidencePercent}%</span>
            </div>
            <Progress value={catProgress.confidencePercent} className="h-2" />
          </div>
          {catProgress.cefrTrail.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">Diễn tiến độ khó:</span>
              {catProgress.cefrTrail.map((stepItem, idx) => (
                <span
                  key={stepItem.questionId + '-' + idx}
                  className={cn(
                    'inline-flex items-center rounded-md px-2 py-0.5 text-[11px] font-semibold',
                    stepItem.isCorrect
                      ? 'bg-primary/15 text-primary'
                      : 'bg-destructive/15 text-destructive',
                  )}
                >
                  #{idx + 1} {stepItem.cefr}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <ExamAttachmentsPanel attachments={globalPaperAttachments} />

      {/* 3-column mock exam workspace matching mockup */}
      <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)_256px]">
        {/* Left sidebar: Tiến độ bài thi & Sections */}
        <aside className="flex flex-col gap-4">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
            <p className="m-0 text-sm font-semibold text-foreground">Tiến độ bài thi</p>
            <div className="mt-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-foreground tabular-nums">
                {progress.answeredCount} / {progress.totalCount} câu
              </span>
              <span className="font-semibold text-muted-foreground tabular-nums">
                {progress.percent}%
              </span>
            </div>
            <Progress value={progress.percent} className="mt-2 h-2" />

            <div className="mt-4 flex flex-col gap-2">
              {sections.map((sec) => {
                const isCurrentSec = activeSection?.skill === sec.skill;
                const firstNum = sec.items[0]?.displayNumber ?? 1;
                const lastNum = sec.items[sec.items.length - 1]?.displayNumber ?? firstNum;
                const secAnswered = sec.items.filter(
                  (it) => (answers[it.question.id] ?? '').trim().length > 0,
                ).length;
                return (
                  <button
                    key={sec.skill}
                    type="button"
                    disabled={isAdaptiveInProgress}
                    onClick={() => {
                      if (isAdaptiveInProgress) return;
                      const first = sec.items[0];
                      if (first) setCurrentIndex(first.globalIndex);
                    }}
                    className={cn(
                      'flex min-h-11 w-full cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors',
                      isCurrentSec
                        ? 'border-primary/35 bg-primary/10 text-foreground'
                        : 'border-transparent bg-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                    )}
                  >
                    <span
                      className={cn(
                        'inline-flex size-8 shrink-0 items-center justify-center rounded-lg border',
                        isCurrentSec
                          ? 'border-primary/30 bg-card text-primary'
                          : 'border-border bg-background text-muted-foreground',
                      )}
                    >
                      <SkillIcon skill={sec.skill} size={16} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="m-0 truncate text-xs font-semibold text-foreground">
                        {sec.label}
                      </p>
                      <p className="m-0 mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                        Câu {firstNum}
                        {lastNum > firstNum ? ` – ${lastNum}` : ''} · {sec.estimatedMinutes} phút
                        {secAnswered > 0 ? ` (${secAnswered}/${sec.items.length})` : ''}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        {/* Center stage: Active question */}
        {activeQuestion && activeSection && (
          <Card className="h-fit border-border bg-card shadow-xs">
            <CardHeader className="border-b border-border/60 pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="shrink-0 text-primary" aria-hidden="true">
                    <SkillIcon skill={activeSection.skill} size={18} />
                  </span>
                  <div>
                    <CardTitle className="text-base">
                      Phần {activeSection.sectionNumber}: {activeSection.label}
                    </CardTitle>
                    <p className="m-0 text-xs text-muted-foreground">
                      {resolveQuestionTypeLabel(activeQuestion.question_type)} ·{' '}
                      {activeQuestion.points} điểm
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                    {isAdaptiveInProgress && catProgress
                      ? `Câu ${catProgress.answeredCount + 1} / ${adaptiveSummary?.max_items ?? 16}`
                      : `Câu ${(activeSectionItem?.sectionIndex ?? 0) + 1} / ${activeSection.items.length}`}
                  </span>
                  {!isAdaptiveInProgress && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={activeOrderPos === 0}
                        onClick={goPrevQuestion}
                        aria-label="Quay lại mục trước"
                        className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <IconChevronLeft size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={activeOrderPos >= orderedGlobalIndices.length - 1}
                        onClick={goNextQuestion}
                        aria-label="Chuyển sang mục sau"
                        className="inline-flex size-11 cursor-pointer items-center justify-center rounded-full border border-border bg-background text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <IconChevronRight size={16} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </CardHeader>

            <CardContent className="flex flex-col gap-4 pt-5">
              {activeAudioAttachments.map((audioAtt) => (
                <ExamWaveformAudioPlayer key={audioAtt.id} attachment={audioAtt} />
              ))}

              <QuestionAttachmentsBlock attachments={activeOtherAttachments} />

              <div
                className="flex flex-col gap-4"
                data-testid="exam-practice-lookup-region"
                data-practice-lookup={practiceLookupEnabled ? 'enabled' : 'disabled'}
              >
                {practiceLookupEnabled ? (
                  <SelectionTranslateWrapper
                    enabled={true}
                    enrollmentId={attempt.enrollment_id}
                    skill={activeQuestion.skill}
                    sourceLabel={paperDisplay.title}
                    className="flex flex-col gap-4"
                  >
                    {activeQuestion.passage && (
                      <div className="whitespace-pre-wrap rounded-xl border border-border bg-muted/45 p-4 text-sm leading-relaxed text-foreground">
                        <ClickableTextWithLookup
                          text={activeQuestion.passage}
                          enrollmentId={attempt.enrollment_id}
                          skill={activeQuestion.skill}
                          sourceLabel={paperDisplay.title}
                        />
                      </div>
                    )}

                    <p className="m-0 whitespace-pre-line text-base font-semibold leading-snug text-foreground">
                      <ClickableTextWithLookup
                        text={activeQuestion.prompt}
                        enrollmentId={attempt.enrollment_id}
                        skill={activeQuestion.skill}
                        sourceLabel={paperDisplay.title}
                      />
                    </p>
                  </SelectionTranslateWrapper>
                ) : (
                  <>
                    {activeQuestion.passage && (
                      <div className="whitespace-pre-wrap rounded-xl border border-border bg-muted/45 p-4 text-sm leading-relaxed text-foreground">
                        {activeQuestion.passage}
                      </div>
                    )}

                    <p className="m-0 whitespace-pre-line text-base font-semibold leading-snug text-foreground">
                      {activeQuestion.prompt}
                    </p>
                  </>
                )}
              </div>

              {(activeQuestion.question_type === 'mcq' ||
                activeQuestion.question_type === 'true_false') && (
                <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Chọn đáp án">
                  {activeQuestion.options.map((opt) => {
                    const selected =
                      (answers[activeQuestion.id] ?? '').toLowerCase() === opt.key.toLowerCase();
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => setAnswer(activeQuestion.id, opt.key)}
                        className={cn(
                          'flex min-h-12 w-full cursor-pointer items-center gap-3.5 rounded-xl border px-4 py-3 text-left text-sm transition-colors',
                          selected
                            ? 'border-primary/70 bg-primary/10 font-semibold text-foreground'
                            : 'border-border bg-card text-foreground hover:bg-muted/50',
                        )}
                      >
                        <span
                          className={cn(
                            'inline-flex size-5 shrink-0 items-center justify-center rounded-full border transition-colors',
                            selected
                              ? 'border-primary bg-primary text-primary-foreground'
                              : 'border-muted-foreground/45 bg-background',
                          )}
                        >
                          {selected && <IconCheck size={12} stroke={3} aria-hidden="true" />}
                        </span>
                        <span className="inline-flex min-w-5 shrink-0 font-bold uppercase text-foreground">
                          {opt.key === 'true' ? 'Đ' : opt.key === 'false' ? 'S' : opt.key}
                        </span>
                        <span className="flex-1">{opt.text}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {activeQuestion.question_type === 'short_answer' && (
                <Input
                  value={answers[activeQuestion.id] ?? ''}
                  onChange={(e) => setAnswer(activeQuestion.id, e.target.value)}
                  placeholder="Nhập từ hoặc cụm từ đáp án…"
                />
              )}

              {activeQuestion.question_type === 'essay' && (
                <div className="flex flex-col gap-3">
                  {activeQuestion.skill === 'speaking' && (
                    <ExamSpeakingRecorder
                      key={activeQuestion.id}
                      attemptId={attempt.id}
                      questionId={activeQuestion.id}
                      speakingAudioEnabled={Boolean(attempt.speaking_audio_enabled)}
                      hasUploadedAudio={
                        uploadedAudioQuestionIds.has(activeQuestion.id) ||
                        Boolean(attempt.speaking_audio_question_ids?.includes(activeQuestion.id))
                      }
                      transcript={answers[activeQuestion.id] ?? ''}
                      onTranscriptChange={(next) => setAnswer(activeQuestion.id, next)}
                      onAudioUploaded={(qId) =>
                        setUploadedAudioQuestionIds((prev) => new Set([...prev, qId]))
                      }
                    />
                  )}
                  <Textarea
                    rows={7}
                    value={answers[activeQuestion.id] ?? ''}
                    onChange={(e) => setAnswer(activeQuestion.id, e.target.value)}
                    placeholder={
                      activeQuestion.skill === 'speaking'
                        ? 'Bản ghi lời nói sẽ tự điền khi ghi âm, hoặc bạn có thể nhập/sửa trực tiếp tại đây…'
                        : 'Viết câu trả lời của bạn tại đây…'
                    }
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      Số từ:{' '}
                      {
                        (answers[activeQuestion.id] ?? '').trim().split(/\s+/).filter(Boolean)
                          .length
                      }
                    </span>
                    {activeQuestion.rubric?.min_words && (
                      <span>
                        Mục tiêu: {activeQuestion.rubric.min_words}
                        {activeQuestion.rubric.max_words
                          ? `–${activeQuestion.rubric.max_words}`
                          : '+'}{' '}
                        từ
                      </span>
                    )}
                  </div>
                  {activeQuestion.rubric && activeQuestion.rubric.criteria.length > 0 && (
                    <div className="rounded-xl border border-border bg-muted/40 p-3 text-xs">
                      <p className="m-0 mb-1.5 font-semibold text-foreground">
                        Tiêu chí chấm điểm (Rubric)
                      </p>
                      <ul className="m-0 flex flex-col gap-1 pl-4 text-muted-foreground">
                        {activeQuestion.rubric.criteria.map((c) => (
                          <li key={c.code}>
                            <strong className="text-foreground">{c.title}</strong> ({c.max_points}
                            đ): {c.description}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {/* Tip callout matching mockup */}
              <div className="flex items-start gap-2 rounded-xl border border-border/80 bg-muted/35 px-3.5 py-2.5 text-xs text-muted-foreground">
                <IconInfoCircle
                  size={16}
                  className="mt-0.5 shrink-0 text-primary"
                  aria-hidden="true"
                />
                <span>
                  <strong className="text-foreground">Mẹo:</strong>{' '}
                  {resolveExamQuestionTip(activeQuestion)}
                </span>
              </div>
            </CardContent>

            <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-4">
              {isAdaptiveInProgress ? (
                <>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={action.busy || (catProgress?.answeredCount ?? 0) === 0}
                      >
                        Kết thúc sớm
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent workspaceShell="learner">
                      <AlertDialogHeader>
                        <AlertDialogTitle>Kết thúc phiên kiểm tra thích ứng sớm?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Hệ thống sẽ chốt trình độ CEFR ước lượng dựa trên{' '}
                          {catProgress?.answeredCount ?? 0} câu bạn đã trả lời và đồng bộ thẻ lỗi
                          vào sổ từ ôn tập.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Tiếp tục làm</AlertDialogCancel>
                        <AlertDialogAction onClick={handleFinishAdaptiveEarly}>
                          Chốt kết quả ngay
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                  <Button
                    type="button"
                    size="sm"
                    disabled={action.busy || !(answers[activeQuestion.id] ?? '').trim()}
                    onClick={handleSubmitAdaptiveAnswer}
                  >
                    {action.busy ? 'Đang tính câu tiếp…' : 'Xác nhận & Câu tiếp theo'}
                    <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeOrderPos === 0}
                    onClick={goPrevQuestion}
                  >
                    <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                    Câu trước
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={activeOrderPos >= orderedGlobalIndices.length - 1}
                    onClick={goNextQuestion}
                  >
                    Câu tiếp
                    <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                  </Button>
                </>
              )}
            </CardFooter>
          </Card>
        )}

        {/* Right sidebar: Timer + Collapsible question grid + Flag/Save + Submit */}
        <aside className="flex flex-col gap-4">
          {remainingSeconds !== null && (
            <div className="rounded-2xl border border-border bg-card p-4 shadow-xs">
              <div className="flex items-center justify-between gap-1.5 text-xs font-medium text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <IconClock size={15} aria-hidden="true" />
                  <span>Thời gian còn lại</span>
                </span>
                {submittingAction && <Badge variant="secondary">Tạm dừng</Badge>}
              </div>
              <p
                className={cn(
                  'm-0 mt-1.5 text-2xl font-semibold tracking-tight tabular-nums',
                  remainingSeconds <= 120 ? 'text-destructive' : 'text-foreground',
                )}
              >
                {formatCountdownSeconds(remainingSeconds)}
              </p>
              <Progress value={timerPercent} className="mt-2.5 h-1.5" />
            </div>
          )}

          <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-xs">
            <p className="m-0 text-sm font-semibold text-foreground">Danh sách câu hỏi</p>

            <div className="flex flex-col gap-2.5">
              {sections.map((sec) => {
                const collapsed = collapsedSections.has(sec.skill);
                const firstNum = sec.items[0]?.displayNumber ?? 1;
                const lastNum = sec.items[sec.items.length - 1]?.displayNumber ?? firstNum;
                return (
                  <div
                    key={sec.skill}
                    className="border-b border-border/60 pb-2.5 last:border-b-0 last:pb-0"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSectionCollapse(sec.skill)}
                      className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 py-2 text-left text-xs font-semibold text-foreground"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <SkillIcon skill={sec.skill} size={14} />
                        <span>
                          {sec.label} ({firstNum}
                          {lastNum > firstNum ? ` – ${lastNum}` : ''})
                        </span>
                      </span>
                      {collapsed ? (
                        <IconChevronDown size={14} className="text-muted-foreground" />
                      ) : (
                        <IconChevronUp size={14} className="text-muted-foreground" />
                      )}
                    </button>

                    {!collapsed && (
                      <div className="mt-2 grid grid-cols-4 gap-1.5">
                        {sec.items.map((item) => {
                          const status = resolveQuestionStatus({
                            questionId: item.question.id,
                            answers,
                            flagged,
                            details,
                          });
                          const isActive = item.globalIndex === effectiveIndex;
                          return (
                            <button
                              key={item.question.id}
                              type="button"
                              disabled={isAdaptiveInProgress}
                              onClick={() => {
                                if (!isAdaptiveInProgress) setCurrentIndex(item.globalIndex);
                              }}
                              aria-label={`Câu ${item.displayNumber}`}
                              className={cn(
                                'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-lg border text-xs font-semibold tabular-nums transition-colors',
                                isActive &&
                                  'border-primary bg-card text-primary ring-2 ring-primary/30',
                                !isActive &&
                                  status === 'answered' &&
                                  'border-primary bg-primary text-primary-foreground',
                                !isActive &&
                                  status === 'flagged' &&
                                  'border-status-warning-border bg-status-warning-bg text-status-warning-fg',
                                !isActive &&
                                  status === 'unanswered' &&
                                  'border-border bg-muted/35 text-muted-foreground hover:bg-muted',
                              )}
                            >
                              {item.displayNumber}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {!isAdaptiveInProgress && activeQuestion && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button
                  type="button"
                  variant={flagged.has(activeQuestion.id) ? 'secondary' : 'outline'}
                  size="sm"
                  onClick={() => toggleFlag(activeQuestion.id)}
                  className="w-full"
                >
                  <IconFlag data-icon="inline-start" aria-hidden="true" />
                  {flagged.has(activeQuestion.id) ? 'Bỏ dấu' : 'Đánh dấu'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={action.busy}
                  onClick={handleSaveDraft}
                  className="w-full"
                >
                  <IconDeviceFloppy data-icon="inline-start" aria-hidden="true" />
                  Lưu nháp
                </Button>
              </div>
            )}

            {isAdaptiveInProgress ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    type="button"
                    variant="secondary"
                    size="lg"
                    disabled={action.busy || (catProgress?.answeredCount ?? 0) === 0}
                    className="w-full"
                  >
                    {submittingAction === 'finish_cat' ? (
                      <IconLoader2
                        data-icon="inline-start"
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <IconSend data-icon="inline-start" aria-hidden="true" />
                    )}
                    {submittingAction === 'finish_cat'
                      ? 'Đang chốt trình độ…'
                      : 'Kết thúc & Chốt trình độ'}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent workspaceShell="learner">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Kết thúc phiên kiểm tra thích ứng sớm?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Hệ thống sẽ chốt trình độ CEFR ước lượng dựa trên{' '}
                      {catProgress?.answeredCount ?? 0} câu bạn đã trả lời.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Tiếp tục làm</AlertDialogCancel>
                    <AlertDialogAction onClick={handleFinishAdaptiveEarly}>
                      Chốt kết quả ngay
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" size="lg" disabled={action.busy} className="w-full">
                    {submittingAction === 'submit' ? (
                      <IconLoader2
                        data-icon="inline-start"
                        className="animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <IconSend data-icon="inline-start" aria-hidden="true" />
                    )}
                    {submittingAction === 'submit' ? 'Đang nộp & chấm bài…' : 'Nộp bài'}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent workspaceShell="learner">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Xác nhận nộp bài?</AlertDialogTitle>
                    <AlertDialogDescription>
                      Bạn đã trả lời {progress.answeredCount}/{progress.totalCount} câu. Sau khi nộp
                      bài, hệ thống sẽ chấm điểm tự động và hiển thị giải thích chi tiết.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Làm tiếp</AlertDialogCancel>
                    <AlertDialogAction onClick={handleSubmit}>Nộp bài ngay</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </aside>
      </div>
      {paperDisplay.attribution && (
        <p className="m-0 text-right text-xs text-muted-foreground">
          Nguồn ngữ liệu: {paperDisplay.attribution}
        </p>
      )}
    </div>
  );
}
