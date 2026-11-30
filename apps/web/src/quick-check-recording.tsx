import { useEffect, useRef, useState } from 'react';
import { convertAudioBlobToWav } from './audio-wav-encoder';

const recordingLimitSeconds = 90;

type Capture = {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  clock?: ReturnType<typeof setInterval>;
  limit?: ReturnType<typeof setTimeout>;
};

function release(capture: Capture) {
  clearInterval(capture.clock);
  clearTimeout(capture.limit);
  if (capture.recorder?.state === 'recording') capture.recorder.stop();
  capture.stream?.getTracks().forEach((track) => track.stop());
}

export function QuickCheckRecording({
  busy,
  onUpload,
}: {
  busy: boolean;
  onUpload: (blob: Blob, fingerprint: string) => void;
}) {
  const active = useRef<Capture | null>(null);
  const [phase, setPhase] = useState<'idle' | 'requesting' | 'recording' | 'converting'>('idle');
  const [seconds, setSeconds] = useState(0);
  const [sample, setSample] = useState<{ blob: Blob; id: string; src: string }>();
  const [error, setError] = useState('');

  useEffect(
    () => () => {
      const capture = active.current;
      active.current = null;
      if (capture) release(capture);
    },
    [],
  );

  useEffect(
    () => () => {
      if (sample) URL.revokeObjectURL(sample.src);
    },
    [sample],
  );

  function select(blob: Blob) {
    setSample({ blob, id: crypto.randomUUID(), src: URL.createObjectURL(blob) });
  }

  async function record() {
    if (active.current) return;
    setSample(undefined);
    setError('');
    setSeconds(0);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder !== 'function') {
      setError('Trình duyệt chưa thu âm được. Bạn có thể chọn tệp WAV hoặc làm phần Nói sau.');
      return;
    }
    const capture: Capture = {};
    active.current = capture;
    setPhase('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      capture.stream = stream;
      if (active.current !== capture) {
        release(capture);
        return;
      }
      const recorder = new MediaRecorder(stream);
      capture.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        release(capture);
        if (active.current !== capture) return;
        setPhase('converting');
        void (async () => {
          try {
            const wav = await convertAudioBlobToWav(
              new Blob(chunks, { type: recorder.mimeType }),
              recordingLimitSeconds,
            );
            if (active.current !== capture) return;
            if (wav) select(wav);
            else setError('Chưa xử lý được bản ghi. Bạn có thể thu lại hoặc chọn tệp WAV.');
          } catch {
            if (active.current === capture)
              setError('Chưa xử lý được bản ghi. Bạn có thể thu lại hoặc chọn tệp WAV.');
          } finally {
            if (active.current === capture) {
              active.current = null;
              setPhase('idle');
            }
          }
        })();
      };
      recorder.onerror = () => {
        if (active.current !== capture) return;
        active.current = null;
        release(capture);
        setPhase('idle');
        setError('Thu âm bị gián đoạn. Bạn có thể thử lại hoặc làm phần Nói sau.');
      };
      recorder.start();
      capture.clock = setInterval(
        () => setSeconds((count) => Math.min(recordingLimitSeconds, count + 1)),
        1_000,
      );
      capture.limit = setTimeout(() => release(capture), recordingLimitSeconds * 1_000);
      setPhase('recording');
    } catch {
      if (active.current !== capture) return;
      active.current = null;
      release(capture);
      setPhase('idle');
      setError(
        'Chưa dùng được micro. Bạn có thể kiểm tra quyền, chọn tệp WAV hoặc làm phần Nói sau.',
      );
    }
  }

  return (
    <div className="first-conversation-form quick-check-recorder">
      <div className="first-conversation-actions">
        {phase === 'recording' ? (
          <>
            <button
              type="button"
              className="journey-button button-primary"
              onClick={() => {
                if (active.current) release(active.current);
              }}
            >
              Dừng thu âm
            </button>
            <span role="timer" aria-label="Thời lượng thu âm">
              {seconds} / {recordingLimitSeconds} giây
            </span>
          </>
        ) : (
          <button
            type="button"
            className="journey-button button-primary"
            disabled={busy || phase !== 'idle'}
            onClick={() => void record()}
          >
            {sample ? 'Thu lại' : 'Bắt đầu thu âm'}
          </button>
        )}
      </div>
      {phase === 'requesting' && <p role="status">Đang chờ quyền sử dụng micro…</p>}
      {phase === 'converting' && <p role="status">Đang chuẩn bị bản ghi…</p>}
      <label className="first-conversation-field">
        <span>Hoặc chọn bản ghi WAV</span>
        <input
          type="file"
          accept="audio/wav,.wav"
          disabled={busy || phase !== 'idle'}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            setError('');
            select(new Blob([file], { type: 'audio/wav' }));
          }}
        />
      </label>
      {sample && (
        <>
          <audio controls src={sample.src} aria-label="Nghe lại bản ghi của bạn" />
          <button
            type="button"
            className="journey-button button-primary quick-check-fit"
            disabled={busy}
            onClick={() => onUpload(sample.blob, sample.id)}
          >
            Nộp bản ghi
          </button>
        </>
      )}
      {error && (
        <p className="first-conversation-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
