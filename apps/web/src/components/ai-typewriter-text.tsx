import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { splitTypewriterChunks } from './ai-typewriter-utils';

function shouldSkipAnimation(storageKey: string | undefined): boolean {
  if (typeof window === 'undefined') return true;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  if (document.documentElement.dataset.motion === 'reduced') return true;
  if (storageKey) {
    try {
      if (window.sessionStorage.getItem(storageKey) === 'done') return true;
    } catch {
      // Ignore storage access failures in restricted environments
    }
  }
  return false;
}

function markCompleted(storageKey: string | undefined): void {
  if (!storageKey || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(storageKey, 'done');
  } catch {
    // Ignore storage access failures in restricted environments
  }
}

export function AiTypewriterText({
  text,
  storageKey,
  intervalMs = 38,
  className,
  header,
}: {
  text: string;
  storageKey?: string | undefined;
  intervalMs?: number | undefined;
  className?: string | undefined;
  header?: ReactNode | undefined;
}) {
  const chunks = useMemo(() => splitTypewriterChunks(text, 2), [text]);
  const [chunkIndex, setChunkIndex] = useState<number>(() =>
    shouldSkipAnimation(storageKey) ? chunks.length : 0,
  );

  useEffect(() => {
    if (chunks.length === 0) return;
    if (shouldSkipAnimation(storageKey)) {
      setChunkIndex(chunks.length);
      return;
    }

    setChunkIndex(1);
    const effectiveInterval = Math.min(intervalMs, Math.max(18, Math.floor(1550 / chunks.length)));
    const timer = window.setInterval(() => {
      setChunkIndex((prev) => {
        if (prev >= chunks.length) {
          window.clearInterval(timer);
          markCompleted(storageKey);
          return chunks.length;
        }
        const next = prev + 1;
        if (next >= chunks.length) {
          window.clearInterval(timer);
          markCompleted(storageKey);
        }
        return next;
      });
    }, effectiveInterval);

    return () => window.clearInterval(timer);
  }, [chunks, intervalMs, storageKey]);

  const done = chunks.length === 0 || chunkIndex >= chunks.length;
  const visibleText = done ? text : (chunks[Math.max(0, chunkIndex - 1)] ?? '');

  function handleRevealAll() {
    setChunkIndex(chunks.length);
    markCompleted(storageKey);
  }

  return (
    <div className={className ? `fd-typewriter-wrap ${className}` : 'fd-typewriter-wrap'}>
      {header && (
        <div className="fd-typewriter-header">
          <div className="fd-typewriter-title">{header}</div>
          {!done && (
            <button type="button" className="fd-typewriter-skip" onClick={handleRevealAll}>
              Hiện toàn bộ
            </button>
          )}
        </div>
      )}
      {done ? (
        <div className="fd-typewriter">
          <span className="fd-typewriter-live">{text}</span>
        </div>
      ) : (
        <>
          <span className="sr-only">{text}</span>
          <div className="fd-typewriter" aria-hidden="true" onClick={handleRevealAll}>
            <span className="fd-typewriter-sizer">{text}</span>
            <span className="fd-typewriter-live">
              {visibleText}
              <span className="fd-typewriter-caret" />
            </span>
          </div>
        </>
      )}
      {!header && !done && (
        <button type="button" className="fd-typewriter-skip" onClick={handleRevealAll}>
          Hiện toàn bộ
        </button>
      )}
    </div>
  );
}
