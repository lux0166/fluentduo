import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconHeadphones,
  IconPlayerPauseFilled,
  IconPlayerPlayFilled,
  IconRewindBackward5,
  IconVolume,
  IconVolumeOff,
} from '@tabler/icons-react';

const BAR_COUNT = 48;
const SILENT_BAR_LEVEL = 0.08;
const SPEEDS = [1, 0.85, 1.15] as const;
const MAX_WAVEFORM_CACHE = 64;
const waveformCache = new Map<string, { bars: readonly number[]; duration: number }>();

function silentBaselineBars(count: number): number[] {
  return Array.from({ length: count }, () => SILENT_BAR_LEVEL);
}

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function extractWaveformPeaks(buffer: AudioBuffer, bars: number): number[] {
  const channel = buffer.getChannelData(0);
  const length = channel.length;
  if (length === 0) return silentBaselineBars(bars);
  const blockSize = Math.max(1, Math.floor(length / bars));
  const raw: number[] = [];
  let maxRms = 0;

  for (let b = 0; b < bars; b++) {
    const start = b * blockSize;
    const end = Math.min(length, start + blockSize);
    let sumSq = 0;
    const count = Math.max(1, end - start);
    for (let i = start; i < end; i++) {
      const sample = channel[i] ?? 0;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / count);
    raw.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  if (maxRms <= 0.0001) return silentBaselineBars(bars);
  return raw.map((val) => {
    const normalized = Math.pow(val / maxRms, 0.72);
    return Math.max(0.16, Math.min(1, Number(normalized.toFixed(3))));
  });
}

export function WaveformAudioPlayer({
  src,
  label = 'Đoạn hội thoại · Bạn có thể nghe lại',
  ariaLabel,
  compact = false,
  pausedExternally = false,
}: {
  src: string;
  label?: string;
  ariaLabel: string;
  compact?: boolean;
  pausedExternally?: boolean;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const sliderRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const [bars, setBars] = useState<readonly number[] | null>(
    () => waveformCache.get(src)?.bars ?? null,
  );
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [speedIndex, setSpeedIndex] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [audioError, setAudioError] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  const speed = SPEEDS[speedIndex] ?? 1;
  const speedRef = useRef(speed);
  speedRef.current = speed;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;

  // Decode real waveform peaks from the WAV asset (cached by src; gracefully falls back if AudioContext unavailable).
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    const cached = waveformCache.get(src);
    setBars(cached ? cached.bars : null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(cached ? cached.duration : 0);
    setAudioError(false);

    if (cached) {
      return () => {
        active = false;
        controller.abort();
      };
    }

    async function decodePeaks() {
      const AudioCtx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      let ctx: AudioContext | null = null;
      try {
        const res = await fetch(src, { signal: controller.signal });
        if (!res.ok) return;
        const arrayBuffer = await res.arrayBuffer();
        if (!active) return;
        ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(arrayBuffer);
        if (!active) return;
        const peaks = extractWaveformPeaks(decoded, BAR_COUNT);
        const dur = decoded.duration > 0 ? decoded.duration : 0;
        if (waveformCache.size >= MAX_WAVEFORM_CACHE) {
          const oldest = waveformCache.keys().next().value;
          if (oldest) waveformCache.delete(oldest);
        }
        waveformCache.set(src, { bars: peaks, duration: dur });
        setBars(peaks);
        if (dur > 0) {
          setDuration((prev) => (prev > 0 ? prev : dur));
        }
      } catch {
        // Keep the plain linear scrub track when offline/aborted/AudioContext unavailable.
      } finally {
        if (ctx) await ctx.close().catch(() => undefined);
      }
    }

    void decodePeaks();
    return () => {
      active = false;
      controller.abort();
    };
  }, [src, retryKey]);

  // Pause cleanly when an external dialog/transition requests silence.
  useEffect(() => {
    if (!pausedExternally) return;
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    setPlaying(false);
  }, [pausedExternally]);

  // Smooth 60fps progress updates while playing.
  useEffect(() => {
    if (!playing) return;
    let rafId = 0;
    const tick = () => {
      const el = audioRef.current;
      if (el) setCurrentTime(el.currentTime);
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playing]);

  const togglePlay = useCallback(() => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      if (el.ended) el.currentTime = 0;
      el.playbackRate = speed;
      void el.play().catch(() => {
        setPlaying(false);
      });
    } else {
      el.pause();
    }
  }, [speed]);

  const seekTo = useCallback(
    (nextTime: number) => {
      const el = audioRef.current;
      const limit = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      if (limit <= 0) return;
      const clamped = Math.max(0, Math.min(limit, nextTime));
      if (el) el.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [duration],
  );

  const scrubFromClientX = useCallback(
    (clientX: number) => {
      const track = sliderRef.current;
      const el = audioRef.current;
      const limit = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      if (!track || limit <= 0) return;
      const rect = track.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      seekTo(ratio * limit);
    },
    [duration, seekTo],
  );

  const cycleSpeed = useCallback(() => {
    setSpeedIndex((prev) => {
      const nextIdx = (prev + 1) % SPEEDS.length;
      const nextRate = SPEEDS[nextIdx] ?? 1;
      if (audioRef.current) audioRef.current.playbackRate = nextRate;
      return nextIdx;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (audioRef.current) audioRef.current.muted = next;
      return next;
    });
  }, []);

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;
  const activeBarIndex =
    progress > 0 ? Math.min(BAR_COUNT - 1, Math.floor(progress * BAR_COUNT)) : -1;

  return (
    <div
      className={
        compact ? 'aw-audio-box aw-wave-player aw-wave-compact' : 'aw-audio-box aw-wave-player'
      }
    >
      <audio
        key={retryKey}
        ref={audioRef}
        className="sr-only"
        preload={compact ? 'none' : 'metadata'}
        src={src}
        aria-label={ariaLabel}
        onLoadedMetadata={(event) => {
          const el = event.currentTarget;
          el.playbackRate = speedRef.current;
          el.muted = mutedRef.current;
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
          setAudioError(false);
        }}
        onDurationChange={(event) => {
          const el = event.currentTarget;
          if (Number.isFinite(el.duration) && el.duration > 0) setDuration(el.duration);
        }}
        onTimeUpdate={(event) => {
          setCurrentTime(event.currentTarget.currentTime);
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          if (duration > 0) setCurrentTime(duration);
        }}
        onError={() => {
          setPlaying(false);
          setAudioError(true);
        }}
      />

      <div className="aw-wave-top">
        <span className="aw-audio-box-label">
          <IconHeadphones size={15} stroke={1.9} aria-hidden="true" />
          <span>{label}</span>
        </span>
        <div className="aw-wave-meta">
          <span className="aw-wave-time" aria-live="off">
            {formatAudioTime(currentTime)} / {formatAudioTime(duration)}
          </span>
          <button
            type="button"
            className="aw-wave-speed-btn"
            aria-label={`Tốc độ phát hiện tại ${speed}x, bấm để đổi`}
            onClick={cycleSpeed}
          >
            {speed}×
          </button>
        </div>
      </div>

      <div className="aw-wave-transport">
        <button
          type="button"
          className="aw-wave-play-btn"
          aria-label={playing ? 'Tạm dừng đoạn hội thoại' : 'Phát đoạn hội thoại'}
          onClick={togglePlay}
        >
          {playing ? (
            <IconPlayerPauseFilled size={18} aria-hidden="true" />
          ) : (
            <IconPlayerPlayFilled size={18} aria-hidden="true" />
          )}
        </button>

        <div
          ref={sliderRef}
          role="slider"
          tabIndex={0}
          className="aw-wave-bars"
          aria-label="Vị trí phát đoạn hội thoại"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration)}
          aria-valuenow={Math.round(currentTime)}
          aria-valuetext={`${formatAudioTime(currentTime)} trên ${formatAudioTime(duration)}`}
          onPointerDown={(event) => {
            draggingRef.current = true;
            event.currentTarget.setPointerCapture(event.pointerId);
            scrubFromClientX(event.clientX);
          }}
          onPointerMove={(event) => {
            if (!draggingRef.current) return;
            scrubFromClientX(event.clientX);
          }}
          onPointerUp={(event) => {
            draggingRef.current = false;
            if (event.currentTarget.hasPointerCapture(event.pointerId)) {
              event.currentTarget.releasePointerCapture(event.pointerId);
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
          }}
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              seekTo(currentTime - 5);
            } else if (event.key === 'ArrowRight') {
              event.preventDefault();
              seekTo(currentTime + 5);
            } else if (event.key === 'Home') {
              event.preventDefault();
              seekTo(0);
            } else if (event.key === 'End') {
              event.preventDefault();
              seekTo(duration);
            } else if (event.key === ' ') {
              event.preventDefault();
              togglePlay();
            }
          }}
        >
          {bars ? (
            bars.map((amp, idx) => {
              const barCenter = (idx + 0.5) / BAR_COUNT;
              const state =
                idx === activeBarIndex
                  ? 'head'
                  : barCenter <= progress && progress > 0
                    ? 'played'
                    : 'idle';
              return (
                <span
                  key={idx}
                  className="aw-wave-bar"
                  data-state={state}
                  style={{ height: `${Math.round(amp * 100)}%` }}
                  aria-hidden="true"
                />
              );
            })
          ) : (
            <span className="aw-wave-track" aria-hidden="true">
              <span
                className="aw-wave-track-fill"
                style={{ width: `${Math.round(progress * 1000) / 10}%` }}
              />
            </span>
          )}
        </div>

        <div className="aw-wave-actions">
          <button
            type="button"
            className="aw-wave-icon-btn"
            aria-label="Tua lại 5 giây"
            title="Tua lại 5 giây"
            onClick={() => seekTo(currentTime - 5)}
          >
            <IconRewindBackward5 size={18} stroke={1.85} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="aw-wave-icon-btn"
            aria-label={muted ? 'Bật tiếng' : 'Tắt tiếng'}
            title={muted ? 'Bật tiếng' : 'Tắt tiếng'}
            onClick={toggleMute}
          >
            {muted ? (
              <IconVolumeOff size={18} stroke={1.85} aria-hidden="true" />
            ) : (
              <IconVolume size={18} stroke={1.85} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {audioError && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[color:var(--aw-coral)]">
          <span>Không tải được tệp âm thanh. Kiểm tra kết nối và thử lại.</span>
          <button
            type="button"
            className="cursor-pointer rounded border border-[color:var(--aw-coral)] bg-[color:var(--aw-surface)] px-2.5 py-1 font-semibold text-[color:var(--aw-coral)] hover:bg-[color:var(--aw-coral-soft)]"
            onClick={() => {
              setAudioError(false);
              setRetryKey((n) => n + 1);
            }}
          >
            Thử tải lại âm thanh
          </button>
        </div>
      )}
    </div>
  );
}
