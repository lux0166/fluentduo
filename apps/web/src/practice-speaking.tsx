import { useEffect, useMemo, useRef, useState } from 'react';
import { IconCheck, IconClock, IconMicrophone, IconPlayerStop } from '@tabler/icons-react';
import { useAction } from './api';
import type { Output } from './api';
import { convertAudioBlobToWav } from './audio-wav-encoder';
import { errorMessage } from './copy';
import { formatCriterionDisplayTitle } from './rubric-catalog';
import { Empty, Field, Notice } from './ui';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';

const SPEAKING_VOICE_BARS = [
  42, 68, 54, 88, 76, 46, 92, 64, 52, 84, 70, 48, 86, 62, 74, 44,
] as const;

type PracticeSession = Output<'/api/v1/ai-practice/sessions/{id}'>;
type PracticeAttempt = PracticeSession['attempts'][number];
type AttemptSubmitResponse = Output<'/api/v1/ai-practice/sessions/{id}/attempts', 'post', 201>;
type SpeakingFeedback = Extract<
  NonNullable<PracticeAttempt['ai_feedback_payload']>,
  { kind: 'speaking_feedback' }
>;
type ErrorCategory = SpeakingFeedback['errors'][number]['category'];
type SpeechCapture = {
  controller: AbortController;
  recorder?: MediaRecorder;
  finishRecognition?: () => void;
};

const DIFFICULTY_LABELS: Record<PracticeSession['difficulty_band'], string> = {
  foundation: 'Nền tảng',
  core: 'Trọng tâm',
  stretch: 'Mở rộng',
};

const ERROR_CATEGORY_LABELS: Record<ErrorCategory, string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc & liên kết',
};

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

function getLatestSpeakingTranscript(attempts: readonly PracticeAttempt[]): string {
  for (let i = attempts.length - 1; i >= 0; i -= 1) {
    const att = attempts[i];
    if (att?.transcript_text) {
      return att.transcript_text;
    }
    const sub = att?.submission_payload;
    if (sub && 'transcript_text' in sub && sub.transcript_text) {
      return sub.transcript_text;
    }
  }
  return '';
}

function formatDeltaBadge(
  delta: number | null,
  unitLabel: string,
): { text: string; tone: 'positive' | 'neutral' | 'negative' } | null {
  if (delta === null) return null;
  if (delta > 0) {
    return { text: `+${delta} ${unitLabel} so với lượt trước`, tone: 'positive' };
  }
  if (delta < 0) {
    return { text: `${delta} ${unitLabel} so với lượt trước`, tone: 'negative' };
  }
  return { text: `Giữ nguyên (${delta} ${unitLabel}) so với lượt trước`, tone: 'neutral' };
}

function formatSeconds(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

function renderHighlightedTranscript(text: string, errors: SpeakingFeedback['errors']) {
  if (!text) return null;
  const needles = errors
    .filter((err) => Boolean(err.quote))
    .map((err) => ({ quote: err.quote, correction: err.correction }));
  if (needles.length === 0) return <span>{text}</span>;

  const segments: Array<{ kind: 'text' | 'err'; text: string; correction?: string }> = [];
  let cursor = 0;
  while (cursor < text.length) {
    let bestIdx = -1;
    let bestItem: { quote: string; correction: string } | undefined;
    for (const item of needles) {
      const idx = text.indexOf(item.quote, cursor);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
        bestItem = item;
      }
    }
    if (bestIdx === -1 || !bestItem) {
      segments.push({ kind: 'text', text: text.slice(cursor) });
      break;
    }
    if (bestIdx > cursor) {
      segments.push({ kind: 'text', text: text.slice(cursor, bestIdx) });
    }
    segments.push({
      kind: 'err',
      text: bestItem.quote,
      correction: bestItem.correction,
    });
    cursor = bestIdx + bestItem.quote.length;
  }

  return (
    <>
      {segments.map((seg, idx) =>
        seg.kind === 'err' ? (
          <span key={idx} className="learner-err-span" title={`Gợi ý sửa: ${seg.correction ?? ''}`}>
            {seg.text}
          </span>
        ) : (
          <span key={idx}>{seg.text}</span>
        ),
      )}
    </>
  );
}

const OMITTED_CRITERION_LABELS: Record<string, string> = {
  pronunciation: 'Phát âm',
  pronunciation_intelligibility: 'Phát âm & Độ rõ tiếng',
};

function omittedCriterionLabel(code: string) {
  return OMITTED_CRITERION_LABELS[code] ?? 'Phát âm';
}

const DEFAULT_SUPPORTED_AUDIO_MIMES = [
  'audio/wav',
  'audio/webm',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
] as const;

const MIME_DISPLAY_LABELS: Record<string, string> = {
  'audio/wav': 'WAV',
  'audio/webm': 'WebM',
  'audio/ogg': 'OGG',
  'audio/mpeg': 'MP3',
  'audio/mp4': 'MP4',
};

function formatSupportedMimesLabel(mimes: readonly string[]): string {
  const labels = mimes.map((m) => MIME_DISPLAY_LABELS[m] ?? m);
  return labels.length > 0 ? labels.join(', ') : 'WAV';
}

function normalizeClientAudioMime(rawMime: string): string {
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'audio/x-wav' || base === 'audio/wave') return 'audio/wav';
  if (base === 'audio/mp3') return 'audio/mpeg';
  if (base === 'audio/m4a' || base === 'audio/x-m4a') return 'audio/mp4';
  return base;
}

function buildAudioAcceptAttr(mimes: readonly string[]): string {
  const expanded = new Set<string>();
  for (const m of mimes) {
    expanded.add(m);
    if (m === 'audio/wav') expanded.add('audio/x-wav');
  }
  return [...expanded].join(',');
}

export function PracticeSpeakingWorkspace({
  session,
  audioMode = 'browser_only',
  supportedAudioMimes = DEFAULT_SUPPORTED_AUDIO_MIMES,
  attemptAudioReplays,
  isVisible = true,
  onAttemptAudioSaved,
  onSessionUpdated,
}: {
  session: PracticeSession;
  audioMode?: 'browser_only' | 'provider_audio';
  supportedAudioMimes?: readonly string[];
  attemptAudioReplays?: Record<number, { url: string; filename: string }>;
  isVisible?: boolean;
  onAttemptAudioSaved?: (
    sessionId: string,
    attemptNumber: number,
    audio: { url: string; filename: string },
  ) => void;
  onSessionUpdated: (next: PracticeSession) => void;
}) {
  const prompt = session.prompt_payload?.skill === 'speaking' ? session.prompt_payload : null;
  const attempts = useMemo(
    () => [...session.attempts].sort((a, b) => a.attempt_number - b.attempt_number),
    [session.attempts],
  );
  const latestAttempt = attempts[attempts.length - 1];
  const [viewedAttemptNum, setViewedAttemptNum] = useState<number | null>(
    latestAttempt?.attempt_number ?? null,
  );
  const [transcriptText, setTranscriptText] = useState<string>(() =>
    getLatestSpeakingTranscript(attempts),
  );
  const [inputModality, setInputModality] = useState<'speech_recognition' | 'typed_fallback'>(
    'typed_fallback',
  );
  const [localNotice, setLocalNotice] = useState('');
  const [pendingSubmittedAttempt, setPendingSubmittedAttempt] = useState<{
    id: string;
    attemptNumber: number;
  } | null>(null);
  const [timerMode, setTimerMode] = useState<'idle' | 'prep' | 'speaking'>('idle');
  const [remainingSeconds, setRemainingSeconds] = useState<number>(0);
  const [isCapturing, setIsCapturing] = useState(false);
  const [isFinalizing, setIsFinalizing] = useState(false);
  const [isEncodingAudio, setIsEncodingAudio] = useState(false);
  const [attachedAudio, setAttachedAudio] = useState<{
    blob: Blob;
    filename: string;
    url: string;
  } | null>(null);
  const [attemptAudioMap, setAttemptAudioMap] = useState<
    Record<number, { url: string; filename: string }>
  >({});

  const captureRef = useRef<SpeechCapture | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sessionGenRef = useRef(0);
  const captureStartedAtRef = useRef<number | null>(null);
  const measuredDurationSecRef = useRef<number | null>(null);
  const speakingTimerElapsedRef = useRef<number>(0);
  const attemptAudioUrlsRef = useRef<string[]>([]);
  const attachedAudioUrlRef = useRef<string | null>(null);
  const submitAction = useAction();
  const completeAction = useAction();

  const effectiveSupportedMimes =
    supportedAudioMimes.length > 0 ? supportedAudioMimes : DEFAULT_SUPPORTED_AUDIO_MIMES;
  const supportedFormatsLabel = formatSupportedMimesLabel(effectiveSupportedMimes);
  const audioAcceptAttr = buildAudioAcceptAttr(effectiveSupportedMimes);

  const effectiveAttemptAudioMap = attemptAudioReplays ?? attemptAudioMap;

  function replaceAttachedAudio(next: { blob: Blob; filename: string } | null) {
    if (attachedAudioUrlRef.current) {
      URL.revokeObjectURL(attachedAudioUrlRef.current);
      attachedAudioUrlRef.current = null;
    }
    if (!next) {
      setAttachedAudio(null);
      return;
    }
    const nextUrl = URL.createObjectURL(next.blob);
    attachedAudioUrlRef.current = nextUrl;
    setAttachedAudio({
      blob: next.blob,
      filename: next.filename,
      url: nextUrl,
    });
  }

  function clearAttemptAudioReplays() {
    for (const url of attemptAudioUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    attemptAudioUrlsRef.current = [];
    setAttemptAudioMap({});
  }

  useEffect(() => {
    sessionGenRef.current += 1;
    setTranscriptText(getLatestSpeakingTranscript(attempts));
    setInputModality('typed_fallback');
    setLocalNotice('');
    setPendingSubmittedAttempt(null);
    setTimerMode('idle');
    setRemainingSeconds(0);
    setIsCapturing(false);
    setIsFinalizing(false);
    setIsEncodingAudio(false);
    captureStartedAtRef.current = null;
    measuredDurationSecRef.current = null;
    speakingTimerElapsedRef.current = 0;
    replaceAttachedAudio(null);
    clearAttemptAudioReplays();
    if (fileInputRef.current) fileInputRef.current.value = '';
    setViewedAttemptNum(latestAttempt?.attempt_number ?? null);
    return () => {
      sessionGenRef.current += 1;
      const capture = captureRef.current;
      captureRef.current = null;
      capture?.controller.abort();
      if (attachedAudioUrlRef.current) {
        URL.revokeObjectURL(attachedAudioUrlRef.current);
        attachedAudioUrlRef.current = null;
      }
      for (const url of attemptAudioUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      attemptAudioUrlsRef.current = [];
    };
  }, [session.id]);

  useEffect(() => {
    if (!isVisible && captureRef.current) {
      stopSpeechCapture(true);
    }
  }, [isVisible]);

  useEffect(() => {
    if (latestAttempt) {
      setViewedAttemptNum(latestAttempt.attempt_number);
    }
  }, [latestAttempt?.id]);

  useEffect(() => {
    if (!pendingSubmittedAttempt) return;
    const tracked = attempts.find((att) => att.id === pendingSubmittedAttempt.id);
    if (!tracked) return;
    if (tracked.status === 'succeeded') {
      setLocalNotice(`Đã nhận phản hồi bài nói lượt ${pendingSubmittedAttempt.attemptNumber}/3.`);
      setPendingSubmittedAttempt(null);
    } else if (tracked.status === 'failed') {
      setViewedAttemptNum(pendingSubmittedAttempt.attemptNumber);
      setLocalNotice('');
      setPendingSubmittedAttempt(null);
    }
  }, [pendingSubmittedAttempt, attempts]);

  useEffect(() => {
    if (timerMode === 'idle' || remainingSeconds <= 0) {
      if (remainingSeconds <= 0 && timerMode !== 'idle') {
        setTimerMode('idle');
      }
      return;
    }
    const timer = window.setTimeout(() => {
      if (timerMode === 'speaking') {
        speakingTimerElapsedRef.current += 1;
      }
      setRemainingSeconds((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [timerMode, remainingSeconds]);

  if (!prompt) {
    return (
      <Empty>
        {session.status === 'queued'
          ? 'Hệ thống đang chuẩn bị đề bài luyện nói…'
          : session.status === 'expired'
            ? 'Phiên luyện Nói này đã hết hạn (quá 7 ngày). Hãy tạo phiên mới để tiếp tục luyện tập.'
            : 'Không tìm thấy đề bài luyện nói cho phiên này.'}
      </Empty>
    );
  }

  const hasPendingAttempt = attempts.some(
    (att) => att.status === 'queued' || att.status === 'running',
  );
  const hasSucceededAttempt = attempts.some((att) => att.status === 'succeeded');
  const reusableFailedAttempt =
    latestAttempt?.status === 'failed' &&
    (latestAttempt.error_code === 'AI_INVALID_OUTPUT' ||
      latestAttempt.error_code === 'AI_PROVIDER_ERROR' ||
      latestAttempt.error_code === 'AI_TIMEOUT')
      ? latestAttempt
      : null;
  const nextAttemptNumber = reusableFailedAttempt
    ? reusableFailedAttempt.attempt_number
    : attempts.length + 1;
  const canSubmitAttempt =
    (session.status === 'ready' || session.status === 'in_progress') &&
    (attempts.length < 3 || Boolean(reusableFailedAttempt)) &&
    !hasPendingAttempt;
  const canComplete = session.status === 'in_progress' && hasSucceededAttempt && !hasPendingAttempt;

  const viewedAttempt =
    attempts.find((a) => a.attempt_number === viewedAttemptNum) ?? latestAttempt;
  const viewedFeedback =
    viewedAttempt?.ai_feedback_payload?.kind === 'speaking_feedback'
      ? viewedAttempt.ai_feedback_payload
      : null;

  const words = countWords(transcriptText);
  const deltaBadge = viewedFeedback
    ? formatDeltaBadge(viewedFeedback.delta_from_previous, viewedFeedback.unit_label)
    : null;

  function recordElapsedCaptureSeconds() {
    if (captureStartedAtRef.current !== null) {
      const elapsed = Math.max(1, Math.round((Date.now() - captureStartedAtRef.current) / 1000));
      measuredDurationSecRef.current = Math.min(180, elapsed);
      captureStartedAtRef.current = null;
    }
  }

  function startSpeechCapture() {
    if (!isVisible || captureRef.current) return;
    setLocalNotice('');
    const sessGen = sessionGenRef.current;
    const mediaDevices = navigator.mediaDevices;
    const canRecord =
      audioMode === 'provider_audio' &&
      typeof mediaDevices?.getUserMedia === 'function' &&
      typeof MediaRecorder === 'function';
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

    if (!SpeechRecCtor && !canRecord) {
      captureStartedAtRef.current = null;
      setInputModality('typed_fallback');
      setLocalNotice(
        audioMode === 'provider_audio'
          ? `Trình duyệt hiện tại chưa hỗ trợ thu âm trực tiếp. Hãy chọn tệp thu âm (${supportedFormatsLabel}) hoặc nhập văn bản lời nói vào ô bên dưới.`
          : 'Trình duyệt hiện tại không bật Web Speech Recognition. Bạn có thể nhập hoặc dán trực tiếp nội dung lời nói vào ô văn bản bên dưới để AI chấm điểm 3/4 tiêu chí.',
      );
      return;
    }

    captureStartedAtRef.current = Date.now();
    measuredDurationSecRef.current = null;
    const capture: SpeechCapture = { controller: new AbortController() };
    const { controller } = capture;
    captureRef.current = capture;
    setIsCapturing(true);
    let recognizing = false;
    if (SpeechRecCtor)
      try {
        const rec = new SpeechRecCtor();
        rec.lang = 'en-US';
        rec.continuous = true;
        rec.interimResults = true;
        rec.onresult = (event) => {
          if (captureRef.current !== capture || controller.signal.aborted) return;
          const chunks: string[] = [];
          for (let i = 0; i < event.results.length; i += 1) {
            const item = event.results[i]?.[0];
            if (item?.transcript) chunks.push(item.transcript);
          }
          if (chunks.length > 0) {
            setInputModality('speech_recognition');
            setTranscriptText(chunks.join(' ').trim());
          }
        };
        rec.onend = rec.onerror = () => {
          recognizing = false;
          recordElapsedCaptureSeconds();
          if (!canRecord && captureRef.current === capture) stopSpeechCapture(false);
        };
        rec.start();
        recognizing = true;
        if (audioMode === 'browser_only') capture.finishRecognition = () => rec.stop();
        controller.signal.addEventListener(
          'abort',
          () => {
            rec.onresult = rec.onend = rec.onerror = null;
            if (recognizing) rec.stop();
          },
          { once: true },
        );
      } catch {
        if (!canRecord) {
          stopSpeechCapture(false);
          setLocalNotice(
            'Không thể khởi động micro nhận diện giọng nói. Vui lòng nhập văn bản lời nói vào ô bên dưới.',
          );
        }
      }

    if (canRecord) {
      void mediaDevices
        .getUserMedia({ audio: true })
        .then((stream) => {
          const stopTracks = () => stream.getTracks().forEach((track) => track.stop());
          if (controller.signal.aborted) {
            stopTracks();
            return;
          }
          let recorder: MediaRecorder;
          try {
            recorder = new MediaRecorder(stream);
          } catch (error) {
            stopTracks();
            throw error;
          }
          const chunks: BlobPart[] = [];
          recorder.ondataavailable = (e) => {
            if (e.data.size > 0) chunks.push(e.data);
          };
          recorder.onstop = () => {
            stopTracks();
            if (captureRef.current !== capture) return;
            recordElapsedCaptureSeconds();
            stopSpeechCapture(false);
            if (chunks.length > 0) {
              const mime = recorder.mimeType || 'audio/webm';
              const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm';
              const rawBlob = new Blob(chunks, { type: mime });
              setIsEncodingAudio(true);
              void convertAudioBlobToWav(rawBlob).then((wavBlob) => {
                if (sessionGenRef.current !== sessGen) return;
                setIsEncodingAudio(false);
                if (wavBlob) {
                  replaceAttachedAudio({
                    blob: wavBlob,
                    filename: 'speaking-recording.wav',
                  });
                } else if (effectiveSupportedMimes.includes(normalizeClientAudioMime(mime))) {
                  replaceAttachedAudio({
                    blob: rawBlob,
                    filename: `speaking-recording.${ext}`,
                  });
                } else {
                  replaceAttachedAudio(null);
                  setLocalNotice(
                    `Trình duyệt không thể chuyển bản ghi sang định dạng WAV chuẩn. Máy chủ AI hiện tại chỉ hỗ trợ ${supportedFormatsLabel}; vui lòng tải tệp âm thanh đúng định dạng hoặc nhập văn bản lời nói bên dưới.`,
                  );
                }
              });
            } else {
              setLocalNotice('Không thu được âm thanh. Bạn có thể thu lại hoặc nhập lời nói.');
            }
          };
          recorder.onerror = () => {
            if (captureRef.current === capture) stopSpeechCapture(false);
          };
          controller.signal.addEventListener(
            'abort',
            () => {
              try {
                if (recorder.state !== 'inactive') recorder.stop();
              } finally {
                stopTracks();
              }
            },
            { once: true },
          );
          recorder.start();
          capture.recorder = recorder;
          if (!recognizing) {
            setLocalNotice(
              'Đang thu âm trực tiếp bằng micro (không cần Web Speech). Khi dừng thu âm, bản ghi sẽ tự chuyển sang WAV chuẩn để AI chấm đủ 4/4 tiêu chí.',
            );
          }
        })
        .catch(() => {
          if (controller.signal.aborted || captureRef.current !== capture) return;
          stopSpeechCapture(false);
          setLocalNotice(
            `Không thể thu âm bằng micro. Bạn có thể chọn tệp thu âm (${supportedFormatsLabel}) hoặc nhập lời nói vào ô bên dưới.`,
          );
        });
    }
  }

  function stopSpeechCapture(keepRecording = true) {
    recordElapsedCaptureSeconds();
    const capture = captureRef.current;
    if (keepRecording && capture?.finishRecognition) {
      setIsCapturing(false);
      setIsFinalizing(true);
      capture.finishRecognition();
      return;
    }
    const finalizing = Boolean(keepRecording && capture?.recorder);
    if (!finalizing) captureRef.current = null;
    setIsCapturing(false);
    setIsFinalizing(finalizing);
    capture?.controller.abort();
  }

  const waitingForCapture =
    isFinalizing || isEncodingAudio || (audioMode === 'provider_audio' && isCapturing);
  const canSubmitWithAudio = audioMode === 'provider_audio' && attachedAudio !== null;

  function handleAudioFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) {
      setIsEncodingAudio(false);
      replaceAttachedAudio(null);
      return;
    }
    setLocalNotice('');
    const normalizedMime = normalizeClientAudioMime(file.type || '');
    const needsTranscode =
      audioMode === 'provider_audio' &&
      normalizedMime !== '' &&
      !effectiveSupportedMimes.includes(normalizedMime);
    if (needsTranscode) {
      const sessGen = sessionGenRef.current;
      setIsEncodingAudio(true);
      void convertAudioBlobToWav(file).then((wavBlob) => {
        if (sessionGenRef.current !== sessGen) return;
        setIsEncodingAudio(false);
        if (wavBlob) {
          const baseName = (file.name || 'speaking-upload').replace(/\.[^.]+$/, '');
          replaceAttachedAudio({ blob: wavBlob, filename: `${baseName}.wav` });
          setLocalNotice(
            'Đã tự động chuyển đổi tệp âm thanh sang định dạng WAV chuẩn tương thích máy chủ AI.',
          );
        } else {
          replaceAttachedAudio(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
          setLocalNotice(
            `Máy chủ AI hiện tại chỉ hỗ trợ ${supportedFormatsLabel} và trình duyệt không thể chuyển đổi tệp đã chọn. Vui lòng chọn tệp đúng định dạng.`,
          );
        }
      });
      return;
    }
    replaceAttachedAudio({ blob: file, filename: file.name || 'speaking-upload.wav' });
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = transcriptText.trim();
    if (!canSubmitAttempt || waitingForCapture) return;
    if (!canSubmitWithAudio && !trimmed) return;
    stopSpeechCapture(false);
    setLocalNotice('');
    setPendingSubmittedAttempt(null);
    void submitAction.run(
      async () => {
        const submitSessGen = sessionGenRef.current;
        let res: AttemptSubmitResponse;
        const submittedAudioSnapshot = canSubmitWithAudio ? attachedAudio : null;
        if (canSubmitWithAudio && submittedAudioSnapshot) {
          const formData = new FormData();
          formData.append('audio', submittedAudioSnapshot.blob, submittedAudioSnapshot.filename);
          if (trimmed) {
            formData.append('transcript_text', trimmed);
          }
          const fingerprint = `${submittedAudioSnapshot.filename}:${submittedAudioSnapshot.blob.size}:${attempts.length}:${trimmed.slice(0, 40)}`;
          res = await submitAction.sendFormData<AttemptSubmitResponse>(
            `/ai-practice/sessions/${encodeURIComponent(session.id)}/attempts/audio`,
            formData,
            fingerprint,
          );
          if (sessionGenRef.current !== submitSessGen) return;
          const replayUrl = URL.createObjectURL(submittedAudioSnapshot.blob);
          if (onAttemptAudioSaved) {
            onAttemptAudioSaved(session.id, res.attempt.attempt_number, {
              url: replayUrl,
              filename: submittedAudioSnapshot.filename,
            });
          } else {
            attemptAudioUrlsRef.current.push(replayUrl);
            setAttemptAudioMap((prev) => ({
              ...prev,
              [res.attempt.attempt_number]: {
                url: replayUrl,
                filename: submittedAudioSnapshot.filename,
              },
            }));
          }
          replaceAttachedAudio(null);
          if (fileInputRef.current) fileInputRef.current.value = '';
        } else {
          const elapsedDuration =
            measuredDurationSecRef.current ??
            (speakingTimerElapsedRef.current > 0
              ? Math.min(180, speakingTimerElapsedRef.current)
              : null);
          const body: {
            transcript_text: string;
            input_modality: 'speech_recognition' | 'typed_fallback';
            duration_seconds?: number;
          } = {
            transcript_text: trimmed,
            input_modality: inputModality,
          };
          if (elapsedDuration !== null && elapsedDuration >= 1) {
            body.duration_seconds = elapsedDuration;
          }
          res = await submitAction.send<AttemptSubmitResponse>(
            `/ai-practice/sessions/${encodeURIComponent(session.id)}/attempts`,
            {
              method: 'POST',
              body,
            },
            true,
          );
          if (sessionGenRef.current !== submitSessGen) return;
          measuredDurationSecRef.current = null;
          speakingTimerElapsedRef.current = 0;
        }
        onSessionUpdated(res.session);
        setViewedAttemptNum(res.attempt.attempt_number);
        if (res.attempt.status === 'queued' || res.attempt.status === 'running') {
          setPendingSubmittedAttempt({
            id: res.attempt.id,
            attemptNumber: res.attempt.attempt_number,
          });
        } else if (res.attempt.status === 'succeeded') {
          setPendingSubmittedAttempt(null);
          setLocalNotice(`Đã nhận phản hồi bài nói lượt ${res.attempt.attempt_number}/3.`);
        } else {
          setPendingSubmittedAttempt(null);
          setLocalNotice('');
        }
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleComplete() {
    if (!canComplete || waitingForCapture) return;
    stopSpeechCapture(false);
    setLocalNotice('');
    setPendingSubmittedAttempt(null);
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
        setLocalNotice('Đã hoàn thành phiên luyện Nói.');
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <div className="practice-writing-layout" data-testid="practice-speaking-workspace">
      <div className="learner-fleet-canvas-grid">
        <div className="learner-canvas-span-5 lg:sticky lg:top-4 lg:self-start">
          <section className="fleet-canvas-card" aria-label="Đồng hồ bấm giờ và thu âm luyện nói">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="practice-badge-row">
                <IconClock size={18} aria-hidden="true" />
                <strong className="text-sm font-semibold text-foreground">Buồng thu bài nói</strong>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-status-warning-fg tabular-nums">
                  {timerMode !== 'idle'
                    ? formatSeconds(remainingSeconds)
                    : formatSeconds(prompt.speaking_seconds)}{' '}
                  / {formatSeconds(prompt.speaking_seconds)}
                </span>
                {timerMode !== 'idle' && (
                  <span className="pill pending" data-testid="speaking-countdown-pill">
                    {timerMode === 'prep' ? 'Đang chuẩn bị: ' : 'Đang tính giờ nói: '}
                    {formatSeconds(remainingSeconds)}
                  </span>
                )}
              </div>
            </div>

            <span className="text-xs text-muted-foreground tabular-nums">
              Thời gian chuẩn bị: {prompt.prep_seconds}s · Thời gian nói: {prompt.speaking_seconds}s
            </span>

            <div className="fleet-wave-shell h-12" aria-hidden="true">
              {SPEAKING_VOICE_BARS.map((height, idx) => (
                <span
                  key={idx}
                  className={cn(
                    'flex-1 rounded-full transition-colors',
                    isCapturing
                      ? 'bg-[color:var(--learner-teal)]'
                      : 'bg-[color:var(--learner-dot-inactive)]',
                  )}
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {!isCapturing ? (
                <Button
                  type="button"
                  disabled={!canSubmitAttempt || isFinalizing || isEncodingAudio}
                  onClick={startSpeechCapture}
                  data-testid="speaking-start-rec-btn"
                  className="rounded-full"
                >
                  <IconMicrophone data-icon="inline-start" aria-hidden="true" />
                  <span>
                    {audioMode === 'provider_audio'
                      ? 'Thu âm bằng micro (4/4 tiêu chí)'
                      : 'Ghi nhận giọng nói (Micro / Web Speech)'}
                  </span>
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="destructive"
                  className="rounded-full"
                  onClick={() => stopSpeechCapture()}
                  data-testid="speaking-stop-rec-btn"
                >
                  <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                  <span>Dừng thu âm</span>
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                className="rounded-full px-3 text-xs"
                onClick={() => {
                  setTimerMode('prep');
                  setRemainingSeconds(prompt.prep_seconds);
                }}
              >
                Bấm giờ chuẩn bị ({prompt.prep_seconds}s)
              </Button>
              <Button
                type="button"
                variant="outline"
                className="rounded-full px-3 text-xs"
                onClick={() => {
                  speakingTimerElapsedRef.current = 0;
                  setTimerMode('speaking');
                  setRemainingSeconds(prompt.speaking_seconds);
                }}
              >
                Bấm giờ trình bày ({prompt.speaking_seconds}s)
              </Button>
            </div>

            {audioMode === 'provider_audio' && (
              <div className="practice-audio-controls relative">
                <input
                  ref={fileInputRef}
                  id={`speaking-audio-file-${session.id}`}
                  type="file"
                  accept={audioAcceptAttr}
                  disabled={!canSubmitAttempt || submitAction.busy || waitingForCapture}
                  onChange={handleAudioFileSelected}
                  data-testid="speaking-audio-file-input"
                  className="peer sr-only min-h-0"
                />
                <label
                  htmlFor={`speaking-audio-file-${session.id}`}
                  className="fleet-pill-btn peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring peer-disabled:cursor-not-allowed peer-disabled:opacity-50"
                  style={{
                    cursor:
                      canSubmitAttempt && !submitAction.busy && !waitingForCapture
                        ? 'pointer'
                        : 'not-allowed',
                  }}
                >
                  <span>Chọn tệp thu âm ({supportedFormatsLabel})</span>
                </label>
              </div>
            )}

            {attachedAudio && (
              <div>
                <div className="practice-workspace-header" style={{ marginBottom: 4 }}>
                  <span className="muted">
                    Bản thu âm sẵn sàng: <strong>{attachedAudio.filename}</strong> (
                    {Math.max(1, Math.round(attachedAudio.blob.size / 1024))} KB)
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    disabled={submitAction.busy}
                    onClick={() => {
                      replaceAttachedAudio(null);
                      if (fileInputRef.current) fileInputRef.current.value = '';
                    }}
                  >
                    Gỡ tệp âm thanh
                  </Button>
                </div>
                <audio
                  controls
                  src={attachedAudio.url}
                  data-testid="speaking-recorded-audio"
                  style={{ width: '100%' }}
                />
              </div>
            )}

            <div className="flex flex-col gap-2.5 border-t border-border pt-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-foreground">Tiêu chí chấm điểm</span>
                {viewedFeedback && (
                  <strong className="font-semibold text-foreground tabular-nums">
                    {viewedFeedback.overall_score} {viewedFeedback.unit_label}
                  </strong>
                )}
              </div>
              {viewedFeedback && viewedFeedback.criterion_scores.length > 0 ? (
                <>
                  {viewedFeedback.criterion_scores.map((criterion) => {
                    const span = Math.max(1, viewedFeedback.scale_max - viewedFeedback.scale_min);
                    const pct = Math.max(
                      6,
                      Math.min(
                        100,
                        Math.round(((criterion.score - viewedFeedback.scale_min) / span) * 100),
                      ),
                    );
                    return (
                      <div key={criterion.criterion_code} className="flex flex-col gap-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-muted-foreground">
                            {formatCriterionDisplayTitle(criterion.criterion_code, criterion.title)}
                          </span>
                          <strong className="font-semibold text-foreground tabular-nums">
                            {criterion.score}
                          </strong>
                        </div>
                        <div className="learner-bar-track" aria-hidden="true">
                          <div className="learner-bar-fill-teal" style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    );
                  })}
                  {viewedFeedback.criteria_omitted.map((omittedCode) => (
                    <div key={omittedCode} className="flex flex-col gap-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">
                          {formatCriterionDisplayTitle(
                            omittedCode,
                            omittedCriterionLabel(omittedCode),
                          )}
                        </span>
                        <span className="text-muted-foreground">Chưa chấm</span>
                      </div>
                      <div className="learner-bar-track" aria-hidden="true">
                        <div className="learner-bar-fill-amber" style={{ width: '0%' }} />
                      </div>
                    </div>
                  ))}
                </>
              ) : (
                [
                  'Độ trôi chảy & Mạch lạc',
                  'Vốn từ vựng',
                  'Ngữ pháp & Độ chính xác',
                  'Phát âm',
                ].map((label) => (
                  <div key={label} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="text-muted-foreground tabular-nums">—</span>
                    </div>
                    <div className="learner-bar-track" aria-hidden="true">
                      <div className="learner-bar-fill-teal" style={{ width: '0%' }} />
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="learner-canvas-span-7">
          <section className="fleet-canvas-card" aria-label="Đề bài luyện nói">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="m-0 text-sm font-semibold text-foreground">{prompt.prompt_title}</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {session.status === 'completed' && (
                  <span className="pill positive">Đã hoàn thành</span>
                )}
                <span className="fleet-amber-pill tabular-nums">
                  {prompt.speaking_seconds}s · {DIFFICULTY_LABELS[prompt.difficulty_band]}
                </span>
              </div>
            </div>

            <div className="learner-folio">
              <p className="m-0">{prompt.prompt_text}</p>
            </div>

            <div>
              <strong className="mb-1.5 block text-xs font-semibold text-foreground">
                Gợi ý triển khai ý (Cue card)
              </strong>
              <ol className="practice-checklist list-decimal">
                {prompt.cue_points.map((pt, idx) => (
                  <li key={idx}>{pt}</li>
                ))}
              </ol>
            </div>

            {viewedFeedback && viewedFeedback.errors.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-border pt-3">
                <div className="fleet-row-wrap text-sm leading-relaxed text-foreground">
                  {renderHighlightedTranscript(
                    viewedFeedback.transcribed_text || transcriptText,
                    viewedFeedback.errors,
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {viewedFeedback.errors.slice(0, 3).map((err, idx) => (
                    <span key={idx} className="fleet-err-chip">
                      <span>{err.quote}</span>
                      <span aria-hidden="true">→</span>
                      <span className="font-bold text-learner-teal">{err.correction}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 border-t border-border pt-3 sm:grid-cols-2">
              <div>
                <strong className="mb-1.5 block text-xs font-semibold text-foreground">
                  Câu hỏi thảo luận mở rộng (Follow-up)
                </strong>
                <ul className="practice-checklist">
                  {prompt.follow_up_questions.map((q, idx) => (
                    <li key={idx}>{q}</li>
                  ))}
                </ul>
              </div>

              <div>
                <strong className="mb-1.5 block text-xs font-semibold text-foreground">
                  Dàn ý mẫu tham khảo
                </strong>
                <ul className="practice-checklist">
                  {prompt.model_outline.map((step, idx) => (
                    <li key={idx}>{step}</li>
                  ))}
                </ul>
              </div>
            </div>
          </section>

          {localNotice && <Notice>{localNotice}</Notice>}
          {waitingForCapture && (
            <p className="muted" role="status">
              {isEncodingAudio
                ? 'Đang chuyển đổi bản thu âm sang WAV…'
                : !isFinalizing
                  ? 'Dừng thu âm trước khi nộp bài.'
                  : audioMode === 'browser_only'
                    ? 'Đang hoàn tất nhận diện giọng nói…'
                    : 'Đang hoàn tất bản thu âm…'}
            </p>
          )}
          {submitAction.error && <Notice error>{submitAction.error}</Notice>}
          {completeAction.error && <Notice error>{completeAction.error}</Notice>}
          {hasPendingAttempt && (
            <Notice>
              AI đang phân tích nội dung bài nói theo từng tiêu chí chấm điểm. Kết quả sẽ hiển thị
              ngay khi hoàn tất.
            </Notice>
          )}
          {viewedAttempt?.status === 'failed' && (
            <Notice error>
              Lần chấm bài nói thứ {viewedAttempt.attempt_number} tạm thời chưa hoàn tất.{' '}
              {canSubmitAttempt
                ? 'Lượt này không bị trừ, bạn có thể bấm nộp lại ngay.'
                : hasPendingAttempt
                  ? 'Hệ thống đang xử lý lượt nộp khác.'
                  : attempts.length >= 3
                    ? 'Bạn đã dùng hết 3 lượt nộp trong phiên này. Hãy tạo phiên luyện mới để tiếp tục.'
                    : 'Phiên luyện Nói không còn nhận thêm lượt nộp. Hãy tạo phiên luyện mới nếu bạn muốn thử lại.'}
            </Notice>
          )}

          <form className="fleet-canvas-card" onSubmit={handleSubmit}>
            <Field
              id={`speaking-transcript-${session.id}`}
              label="Nội dung bài nói (nhận diện giọng nói hoặc nhập văn bản)"
              help="Bạn có thể dùng nút Ghi nhận giọng nói phía trên hoặc nhập/chỉnh sửa trực tiếp bản lời nói tiếng Anh tại đây (tối đa 3 lượt)."
            >
              <Textarea
                id={`speaking-transcript-${session.id}`}
                className="practice-essay-textarea"
                value={transcriptText}
                onChange={(event) => setTranscriptText(event.target.value)}
                disabled={!canSubmitAttempt || submitAction.busy}
                rows={6}
              />
            </Field>

            <div className="practice-word-row">
              <span className="practice-word-counter in-range">
                Số từ hiện tại: {words} từ · Phương thức:{' '}
                {canSubmitWithAudio
                  ? 'Tải bản thu âm lên máy chủ (chấm 4/4 tiêu chí gồm Phát âm)'
                  : inputModality === 'speech_recognition'
                    ? 'Nhận diện giọng nói trình duyệt'
                    : 'Nhập văn bản (khi không dùng micro)'}
              </span>
            </div>

            <div className="form-actions flex flex-wrap gap-2">
              {canSubmitAttempt ? (
                <Button
                  type="submit"
                  className="rounded-full"
                  disabled={
                    waitingForCapture ||
                    (!canSubmitWithAudio && !transcriptText.trim()) ||
                    submitAction.busy
                  }
                  data-testid="speaking-submit-btn"
                >
                  <IconMicrophone data-icon="inline-start" aria-hidden="true" />
                  <span>
                    {isEncodingAudio
                      ? 'Đang chuyển đổi bản thu âm sang WAV…'
                      : submitAction.busy
                        ? 'Đang gửi bài nói…'
                        : canSubmitWithAudio
                          ? `Nộp bản thu âm Nói (4/4 tiêu chí, lượt ${nextAttemptNumber}/3)`
                          : `Nộp bài Nói (lượt ${nextAttemptNumber}/3)`}
                  </span>
                </Button>
              ) : !hasPendingAttempt ? (
                <span className="muted">
                  {session.status === 'completed'
                    ? 'Phiên luyện Nói đã hoàn thành.'
                    : 'Bạn đã dùng hết 3 lượt nộp trong phiên này.'}
                </span>
              ) : null}

              {canComplete && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-full"
                  disabled={completeAction.busy || waitingForCapture}
                  onClick={handleComplete}
                >
                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                  <span>{completeAction.busy ? 'Đang hoàn tất…' : 'Hoàn thành phiên Nói'}</span>
                </Button>
              )}
            </div>
          </form>

          {attempts.length > 0 && (
            <Tabs
              value={String(viewedAttempt?.attempt_number ?? '')}
              onValueChange={(value) => setViewedAttemptNum(Number(value))}
            >
              <TabsList className="practice-attempt-tabs" aria-label="Các lượt nộp bài Nói">
                {attempts.map((att) => (
                  <TabsTrigger
                    key={att.id}
                    value={String(att.attempt_number)}
                    className="practice-attempt-tab"
                  >
                    Lượt {att.attempt_number}
                    {att.status === 'queued' || att.status === 'running' ? ' (đang chấm…)' : ''}
                  </TabsTrigger>
                ))}
              </TabsList>
              {attempts.map((att) => (
                <TabsContent key={att.id} value={String(att.attempt_number)}>
                  {viewedFeedback && (
                    <section
                      className="practice-writing-layout"
                      aria-label="Nhận xét bài nói theo từng tiêu chí chấm điểm"
                    >
                      <div className="ai-score-summary">
                        <div className="ai-score-highlight">
                          <strong>
                            {viewedFeedback.overall_score} {viewedFeedback.unit_label}
                          </strong>
                          <span>
                            ({viewedFeedback.score_percent}% · đã chấm{' '}
                            {viewedFeedback.criteria_evaluated.length}/
                            {viewedFeedback.criteria_evaluated.length +
                              viewedFeedback.criteria_omitted.length}{' '}
                            tiêu chí)
                          </span>
                        </div>
                        {deltaBadge && (
                          <span className={`practice-delta-badge ${deltaBadge.tone}`}>
                            {deltaBadge.text}
                          </span>
                        )}
                        <p style={{ margin: 0, width: '100%' }}>{viewedFeedback.overall_comment}</p>
                        {viewedFeedback.pronunciation_disclaimer && (
                          <p
                            style={{ margin: 0, width: '100%', fontWeight: 600 }}
                            data-testid="speaking-feedback-disclaimer"
                          >
                            {viewedFeedback.pronunciation_disclaimer}
                          </p>
                        )}
                        {viewedFeedback.transcribed_text && (
                          <p
                            style={{ margin: 0, width: '100%' }}
                            className="muted"
                            data-testid="speaking-transcribed-text"
                          >
                            <strong>Nội dung gỡ băng từ bản thu âm:</strong> “
                            {viewedFeedback.transcribed_text}”
                          </p>
                        )}
                        {viewedAttempt &&
                          effectiveAttemptAudioMap[viewedAttempt.attempt_number] && (
                            <div
                              style={{ width: '100%', marginTop: 8 }}
                              data-testid="speaking-attempt-local-replay"
                            >
                              <p
                                className="muted"
                                style={{ margin: '0 0 4px', fontSize: 'var(--fd-text-xs)' }}
                              >
                                Nghe lại bản thu âm lượt {viewedAttempt.attempt_number} (chỉ lưu tạm
                                trong bộ nhớ trình duyệt phiên hiện tại; máy chủ đã xóa âm thanh gốc
                                sau khi chấm để bảo vệ quyền riêng tư):
                              </p>
                              <audio
                                controls
                                src={effectiveAttemptAudioMap[viewedAttempt.attempt_number]?.url}
                                style={{ width: '100%' }}
                              />
                            </div>
                          )}
                      </div>

                      <ul className="ai-criteria-list" aria-label="Điểm theo từng tiêu chí bài nói">
                        {viewedFeedback.criterion_scores.map((criterion) => (
                          <li key={criterion.criterion_code} className="ai-criterion-card">
                            <div className="ai-criterion-top">
                              <strong>
                                {formatCriterionDisplayTitle(
                                  criterion.criterion_code,
                                  criterion.title,
                                )}
                              </strong>
                              <span className="pill">
                                {criterion.score} / {viewedFeedback.scale_max}{' '}
                                {viewedFeedback.unit_label}
                              </span>
                            </div>
                            <p style={{ margin: 0 }}>{criterion.rationale}</p>
                            <blockquote className="ai-quote">
                              <span className="ai-quote-label">Trích dẫn trong bài nói</span>“
                              {criterion.evidence_quote}”
                            </blockquote>
                          </li>
                        ))}
                        {viewedFeedback.criteria_omitted.map((omittedCode) => (
                          <li
                            key={omittedCode}
                            className="ai-criterion-card"
                            data-testid="speaking-omitted-criterion"
                          >
                            <div className="ai-criterion-top">
                              <strong>
                                {formatCriterionDisplayTitle(
                                  omittedCode,
                                  omittedCriterionLabel(omittedCode),
                                )}
                              </strong>
                              <span className="pill pending">
                                Chưa chấm ở chế độ văn bản/trình duyệt
                              </span>
                            </div>
                            <p className="muted" style={{ margin: 0 }}>
                              Tiêu chí phát âm cần tín hiệu âm thanh gốc hoặc đánh giá trực tiếp từ
                              giáo viên trong buổi học.
                            </p>
                          </li>
                        ))}
                      </ul>

                      <div className="ai-points-grid">
                        <div className="ai-points-card">
                          <div className="practice-badge-row">
                            <IconCheck size={16} aria-hidden="true" />
                            <strong>Điểm làm tốt</strong>
                          </div>
                          <ul>
                            {viewedFeedback.strengths.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="ai-points-card">
                          <strong>Bước cải thiện tiếp theo</strong>
                          <ul>
                            {viewedFeedback.next_steps.map((item, idx) => (
                              <li key={idx}>{item}</li>
                            ))}
                          </ul>
                        </div>
                      </div>

                      {viewedFeedback.errors.length > 0 && (
                        <div>
                          <h3>Lỗi diễn đạt cần khắc phục ({viewedFeedback.errors.length})</h3>
                          <ul className="practice-error-list">
                            {viewedFeedback.errors.map((err, idx) => (
                              <li key={idx} className="practice-error-card">
                                <div className="practice-badge-row">
                                  <span className="pill pending">
                                    {ERROR_CATEGORY_LABELS[err.category]}
                                  </span>
                                </div>
                                <div>
                                  <strong>Lời nói gốc:</strong> “{err.quote}”
                                </div>
                                <div>
                                  <strong>Gợi ý sửa:</strong> “{err.correction}”
                                </div>
                                <p style={{ margin: 0 }} className="muted">
                                  {err.explanation}
                                </p>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </section>
                  )}
                </TabsContent>
              ))}
            </Tabs>
          )}
        </div>
      </div>

      {audioMode === 'provider_audio' ? (
        <div
          className="rounded-2xl border border-border bg-muted/70 px-4 py-3 text-xs leading-relaxed text-foreground"
          role="note"
          data-testid="speaking-audio-mode-banner"
        >
          <strong className="mb-1 block text-sm font-semibold text-foreground">
            Chế độ Âm thanh Máy chủ (Chấm đầy đủ 4/4 tiêu chí gồm Phát âm)
          </strong>
          <span>
            Thu âm trực tiếp hoặc tải tệp âm thanh ({supportedFormatsLabel} · tối đa 5MB / 180 giây)
            để gửi thẳng tới AI chấm đủ <strong>4/4 tiêu chí gồm Phát âm</strong>. Nếu chỉ nhập văn
            bản không đính kèm âm thanh, hệ thống sẽ chấm trung thực 3/4 tiêu chí (bỏ qua Phát âm).
          </span>
        </div>
      ) : (
        <div
          className="rounded-2xl border border-status-warning-border bg-status-warning-bg/70 px-4 py-3 text-xs leading-relaxed text-status-warning-fg"
          role="note"
          data-testid="speaking-partial-rubric-banner"
        >
          <strong className="mb-1 block text-sm font-semibold">
            Chế độ chấm 3/4 tiêu chí Nói (Minh bạch thang điểm)
          </strong>
          <span>
            Ở chế độ trình duyệt / văn bản lời nói, AI chấm 3 tiêu chí có bằng chứng nguyên văn (Độ
            trôi chảy &amp; mạch lạc, Vốn từ vựng, Ngữ pháp). Tiêu chí <strong>Phát âm</strong> được
            đánh dấu rõ là <em>Chưa chấm ở chế độ văn bản/trình duyệt</em>.
          </span>
        </div>
      )}
    </div>
  );
}
