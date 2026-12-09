import { useEffect, useRef, useState } from 'react';
import {
  IconCheck,
  IconMicrophone,
  IconPaperclip,
  IconPlayerStop,
  IconRefresh,
} from '@tabler/icons-react';
import { convertAudioBlobToWav } from './audio-wav-encoder';
import { buildSpeakingRecordingFile } from './progress-timeline-api';
import { Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

const MAX_RECORDING_SECONDS = 180;

interface RecorderCapture {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  clock?: ReturnType<typeof setInterval>;
  meterClock?: ReturnType<typeof setInterval>;
  audioContext?: AudioContext;
  limitTimer?: ReturnType<typeof setTimeout>;
}

function releaseCapture(capture: RecorderCapture) {
  if (capture.clock) clearInterval(capture.clock);
  if (capture.meterClock) clearInterval(capture.meterClock);
  if (capture.limitTimer) clearTimeout(capture.limitTimer);
  if (capture.recorder && capture.recorder.state === 'recording') {
    try {
      capture.recorder.stop();
    } catch {
      // Ignore already stopped recorder
    }
  }
  capture.stream?.getTracks().forEach((track) => track.stop());
  if (capture.audioContext && capture.audioContext.state !== 'closed') {
    void capture.audioContext.close().catch(() => undefined);
  }
}

function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.trunc(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function SpeakingAudioRecorder({
  storageEnabled = true,
  disabled = false,
  onAttach,
}: {
  storageEnabled?: boolean | undefined;
  disabled?: boolean | undefined;
  onAttach: (file: File) => void;
}) {
  const captureRef = useRef<RecorderCapture | null>(null);
  const [phase, setPhase] = useState<'idle' | 'requesting' | 'recording' | 'converting'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [micLevel, setMicLevel] = useState(0);
  const [preview, setPreview] = useState<{ file: File; src: string; durationSec: number } | null>(
    null,
  );
  const [attachedNotice, setAttachedNotice] = useState('');
  const [error, setError] = useState('');

  useEffect(
    () => () => {
      const current = captureRef.current;
      captureRef.current = null;
      if (current) releaseCapture(current);
    },
    [],
  );

  useEffect(
    () => () => {
      if (preview) {
        URL.revokeObjectURL(preview.src);
      }
    },
    [preview],
  );

  if (!storageEnabled) {
    return (
      <div
        className="flex flex-col gap-2 rounded-xl border border-dashed border-border bg-muted/25 p-3.5"
        data-testid="speaking-recorder-storage-disabled"
      >
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <IconMicrophone size={16} stroke={1.75} aria-hidden="true" />
          <span>Ghi âm bài nói trực tiếp</span>
        </div>
        <p className="m-0 text-xs leading-relaxed text-muted-foreground">
          Kho lưu trữ tệp đính kèm hiện đang tắt trên máy chủ nên chưa thể tải bản ghi âm lên trực
          tiếp. Bạn có thể dán liên kết HTTPS tới bản thu âm ở mục liên kết bài làm phía trên.
        </p>
      </div>
    );
  }

  async function startRecording() {
    if (captureRef.current || disabled) return;
    setError('');
    setAttachedNotice('');
    setPreview(null);
    setSeconds(0);
    setMicLevel(0);

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder !== 'function'
    ) {
      setError(
        'Trình duyệt hiện chưa hỗ trợ thu âm trực tiếp. Bạn có thể chọn tệp âm thanh từ thiết bị.',
      );
      return;
    }

    const capture: RecorderCapture = {};
    captureRef.current = capture;
    setPhase('requesting');

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      capture.stream = stream;
      if (captureRef.current !== capture) {
        releaseCapture(capture);
        return;
      }

      const recorder = new MediaRecorder(stream);
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      let recordedSeconds = 0;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };

      recorder.onstop = () => {
        setMicLevel(0);
        releaseCapture(capture);
        if (captureRef.current !== capture) return;
        setPhase('converting');
        void (async () => {
          try {
            const rawBlob = new Blob(chunks, { type: recorder.mimeType || 'audio/webm' });
            const wavBlob = await convertAudioBlobToWav(rawBlob, MAX_RECORDING_SECONDS);
            if (captureRef.current !== capture) return;
            if (!wavBlob) {
              setError('Không thể chuyển đổi bản ghi âm sang WAV. Vui lòng thử ghi lại.');
              return;
            }
            const file = buildSpeakingRecordingFile(wavBlob);
            const src = URL.createObjectURL(wavBlob);
            setPreview({ file, src, durationSec: Math.max(1, recordedSeconds) });
          } catch (caught) {
            if (captureRef.current === capture) {
              setError(
                caught instanceof Error
                  ? caught.message
                  : 'Không thể xử lý bản ghi âm. Vui lòng thử ghi lại.',
              );
            }
          } finally {
            if (captureRef.current === capture) {
              captureRef.current = null;
              setPhase('idle');
            }
          }
        })();
      };

      recorder.onerror = () => {
        if (captureRef.current !== capture) return;
        captureRef.current = null;
        setMicLevel(0);
        releaseCapture(capture);
        setPhase('idle');
        setError('Quá trình ghi âm bị gián đoạn. Vui lòng kiểm tra micro và thử lại.');
      };

      recorder.start();

      try {
        const AudioCtx = window.AudioContext;
        if (typeof AudioCtx === 'function') {
          const audioCtx = new AudioCtx();
          capture.audioContext = audioCtx;
          const source = audioCtx.createMediaStreamSource(stream);
          const analyser = audioCtx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          capture.meterClock = setInterval(() => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (const val of data) {
              const norm = (val - 128) / 128;
              sum += norm * norm;
            }
            const rms = Math.sqrt(sum / Math.max(1, data.length));
            setMicLevel(Math.min(100, Math.round(rms * 240)));
          }, 120);
        }
      } catch {
        setMicLevel(0);
      }

      capture.clock = setInterval(() => {
        recordedSeconds = Math.min(MAX_RECORDING_SECONDS, recordedSeconds + 1);
        setSeconds(recordedSeconds);
      }, 1_000);
      capture.limitTimer = setTimeout(() => {
        if (capture.recorder?.state === 'recording') {
          capture.recorder.stop();
        }
      }, MAX_RECORDING_SECONDS * 1_000);
      setPhase('recording');
    } catch {
      if (captureRef.current !== capture) return;
      captureRef.current = null;
      setMicLevel(0);
      releaseCapture(capture);
      setPhase('idle');
      setError('Không thể truy cập micro. Hãy cấp quyền micro cho trình duyệt rồi thử lại.');
    }
  }

  function stopRecording() {
    const capture = captureRef.current;
    if (capture?.recorder && capture.recorder.state === 'recording') {
      capture.recorder.stop();
    }
  }

  function handleAttach() {
    if (!preview || disabled) return;
    onAttach(preview.file);
    setAttachedNotice(`Đã thêm "${preview.file.name}" vào danh sách tệp bài làm.`);
    setPreview(null);
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-xl border border-border bg-muted/20 p-3.5"
      data-testid="speaking-audio-recorder"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <IconMicrophone size={16} stroke={1.75} aria-hidden="true" />
          <span>Ghi âm bài nói trực tiếp</span>
        </div>
        <Badge variant={phase === 'recording' ? 'destructive' : 'outline'} className="tabular-nums">
          {phase === 'recording'
            ? `Đang ghi · ${formatDurationClock(seconds)} / ${formatDurationClock(MAX_RECORDING_SECONDS)}`
            : phase === 'requesting'
              ? 'Đang xin quyền micro…'
              : phase === 'converting'
                ? 'Đang chuyển WAV…'
                : 'Định dạng WAV · tối đa 3 phút'}
        </Badge>
      </div>

      {phase === 'recording' && (
        <div className="flex items-center gap-3" aria-live="polite">
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-muted" aria-hidden="true">
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-150"
              style={{ width: `${Math.max(6, micLevel)}%` }}
            />
          </div>
          <span className="text-xs font-medium text-muted-foreground tabular-nums">
            {formatDurationClock(seconds)}
          </span>
        </div>
      )}

      {error && <Notice error>{error}</Notice>}
      {attachedNotice && (
        <div className="flex items-center gap-1.5 text-xs font-medium text-status-success-fg">
          <IconCheck size={14} stroke={2} aria-hidden="true" />
          <span>{attachedNotice}</span>
        </div>
      )}

      {preview && (
        <div className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">{preview.file.name}</span>
            <span className="text-muted-foreground tabular-nums">
              {formatDurationClock(preview.durationSec)}
            </span>
          </div>
          <audio
            controls
            preload="metadata"
            src={preview.src}
            className="w-full"
            aria-label="Nghe lại bản ghi âm bài nói"
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" disabled={disabled} onClick={handleAttach}>
              <IconPaperclip data-icon="inline-start" aria-hidden="true" />
              <span>Đính kèm vào bài làm</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled}
              onClick={() => {
                setPreview(null);
                setAttachedNotice('');
              }}
            >
              <IconRefresh data-icon="inline-start" aria-hidden="true" />
              <span>Ghi lại</span>
            </Button>
          </div>
        </div>
      )}

      {!preview && (
        <div className="flex flex-wrap items-center gap-2">
          {phase === 'recording' ? (
            <Button type="button" variant="destructive" size="sm" onClick={stopRecording}>
              <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
              <span>Dừng ghi âm</span>
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={disabled || phase === 'requesting' || phase === 'converting'}
              onClick={() => void startRecording()}
            >
              <IconMicrophone data-icon="inline-start" aria-hidden="true" />
              <span>
                {phase === 'requesting'
                  ? 'Đang mở micro…'
                  : phase === 'converting'
                    ? 'Đang xử lý…'
                    : 'Bắt đầu ghi âm'}
              </span>
            </Button>
          )}
        </div>
      )}
    </div>
  );
}
