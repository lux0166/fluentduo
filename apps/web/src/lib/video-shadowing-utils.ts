import { evaluateDictation, type DictationDiffToken } from './sentence-drill-utils';

export type VideoCefrLevel = 'A2' | 'B1' | 'B2' | 'C1';
export type VideoCefrFilter = 'all' | VideoCefrLevel;
export type VideoDrillMode = 'dictation' | 'shadowing' | 'sentence_builder' | 'comprehension';
export type VideoPlaybackSpeed = 0.75 | 1 | 1.15;

export const VIDEO_CEFR_FILTERS: ReadonlyArray<{ id: VideoCefrFilter; label: string }> = [
  { id: 'all', label: 'Tất cả' },
  { id: 'A2', label: 'A2' },
  { id: 'B1', label: 'B1' },
  { id: 'B2', label: 'B2' },
  { id: 'C1', label: 'C1' },
];

export const VIDEO_PLAYBACK_SPEEDS: readonly VideoPlaybackSpeed[] = [0.75, 1, 1.15];

export const VIDEO_DRILL_MODES: ReadonlyArray<{ id: VideoDrillMode; label: string }> = [
  { id: 'dictation', label: 'Chép chính tả' },
  { id: 'shadowing', label: 'Shadowing' },
  { id: 'sentence_builder', label: 'Xếp câu' },
  { id: 'comprehension', label: 'Trắc nghiệm' },
];

export interface VideoDrillSortable {
  readonly cefr_level: string;
  readonly is_teacher_assigned?: boolean | undefined;
  readonly assigned_by_teacher_id?: string | null | undefined;
}

export function filterAndSortVideoDrills<T extends VideoDrillSortable>(
  clips: readonly T[],
  cefrFilter: VideoCefrFilter,
): T[] {
  const filtered =
    cefrFilter === 'all'
      ? [...clips]
      : clips.filter((clip) => clip.cefr_level.toUpperCase() === cefrFilter);

  const assigned: T[] = [];
  const rest: T[] = [];
  for (const clip of filtered) {
    if (clip.is_teacher_assigned || Boolean(clip.assigned_by_teacher_id)) {
      assigned.push(clip);
    } else {
      rest.push(clip);
    }
  }
  return [...assigned, ...rest];
}

export interface VideoModeProgressEntry {
  readonly completed_segments: number;
  readonly total_segments: number;
  readonly best_score_pct?: number | null | undefined;
  readonly attempts_count?: number | undefined;
}

export interface VideoModeProgressBar {
  readonly mode: VideoDrillMode;
  readonly label: string;
  readonly completedCount: number;
  readonly totalCount: number;
  readonly percent: number;
  readonly valueLabel: string;
}

export function computeVideoModeProgressBars(
  progressByMode:
    Partial<Record<VideoDrillMode, VideoModeProgressEntry | null | undefined>> | null | undefined,
  segmentCount: number,
  quizCount: number,
): VideoModeProgressBar[] {
  const safeSegments = Math.max(0, Math.trunc(segmentCount));
  const safeQuiz = Math.max(0, Math.trunc(quizCount));

  return VIDEO_DRILL_MODES.map(({ id, label }) => {
    const entry = progressByMode?.[id];
    const fallbackTotal = id === 'comprehension' ? safeQuiz : safeSegments;
    const totalCount =
      fallbackTotal > 0
        ? fallbackTotal
        : entry && entry.total_segments > 0
          ? Math.trunc(entry.total_segments)
          : 0;
    const completedCount = Math.min(
      totalCount > 0 ? totalCount : Number.MAX_SAFE_INTEGER,
      Math.max(0, Math.trunc(entry?.completed_segments ?? 0)),
    );
    const percent =
      totalCount > 0
        ? Math.min(100, Math.max(0, Math.round((completedCount / totalCount) * 100)))
        : 0;

    let valueLabel: string;
    if (id === 'comprehension') {
      const hasAttempt =
        completedCount > 0 ||
        (typeof entry?.best_score_pct === 'number' && Number.isFinite(entry.best_score_pct)) ||
        (entry?.attempts_count ?? 0) > 0;
      if (!hasAttempt) {
        valueLabel = 'Chưa làm';
      } else if (
        typeof entry?.best_score_pct === 'number' &&
        Number.isFinite(entry.best_score_pct)
      ) {
        valueLabel = `${Math.round(entry.best_score_pct)}%`;
      } else {
        valueLabel = `${completedCount}/${totalCount}`;
      }
    } else {
      valueLabel = `${completedCount}/${totalCount}`;
    }

    return {
      mode: id,
      label,
      completedCount,
      totalCount,
      percent,
      valueLabel,
    };
  });
}

export interface VideoTranscriptSegmentLike {
  readonly start_sec: number;
  readonly end_sec: number;
}

export function findActiveSegmentIndex(
  segments: readonly VideoTranscriptSegmentLike[],
  currentTimeSec: number,
): number {
  if (segments.length === 0) return -1;
  if (!Number.isFinite(currentTimeSec) || currentTimeSec <= 0) return 0;

  for (let i = 0; i < segments.length; i += 1) {
    const seg = segments[i];
    if (!seg) continue;
    if (currentTimeSec >= seg.start_sec && currentTimeSec < seg.end_sec) {
      return i;
    }
  }

  const last = segments[segments.length - 1];
  if (last && currentTimeSec >= last.end_sec) {
    return segments.length - 1;
  }

  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i];
    if (seg && currentTimeSec >= seg.start_sec) return i;
  }
  return 0;
}

export function formatSegmentTimestamp(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface ShadowingSimilarityResult {
  readonly similarityPercent: number;
  readonly matchedCount: number;
  readonly expectedCount: number;
  readonly isPassed: boolean;
  readonly verdictVi: string;
  readonly missingWords: readonly string[];
  readonly extraWords: readonly string[];
  readonly tokens: readonly DictationDiffToken[];
}

export function evaluateShadowingSimilarity(
  expectedText: string,
  spokenTranscript: string,
): ShadowingSimilarityResult {
  const diff = evaluateDictation(expectedText, spokenTranscript, { expandContractions: true });
  const similarityPercent = diff.accuracyPercent;
  const isPassed = similarityPercent >= 70;

  let verdictVi: string;
  if (similarityPercent >= 85) {
    verdictVi = 'Khớp tốt với nhịp đọc mẫu.';
  } else if (similarityPercent >= 70) {
    verdictVi = 'Đạt mức cơ bản. Có thể lặp lại thêm lượt để rõ âm cuối.';
  } else if (!spokenTranscript.trim()) {
    verdictVi = 'Chưa ghi nhận lời nói. Hãy bật micro hoặc đọc lại câu mẫu.';
  } else {
    verdictVi = 'Nghe lại câu mẫu ở tốc độ 0.75x rồi đọc nối lại.';
  }

  return {
    similarityPercent,
    matchedCount: diff.matchedCount,
    expectedCount: diff.expectedCount,
    isPassed,
    verdictVi,
    missingWords: diff.missingWords,
    extraWords: diff.extraWords,
    tokens: diff.tokens,
  };
}

export interface VideoQuizQuestionLike {
  readonly id: string;
  readonly correct_index: number;
}

export interface VideoQuizEvaluation {
  readonly correctCount: number;
  readonly totalCount: number;
  readonly scorePercent: number;
  readonly resultsByQuestionId: Readonly<Record<string, boolean>>;
}

export function evaluateVideoQuizAnswers(
  questions: readonly VideoQuizQuestionLike[],
  selectedIndexByQuestionId: Readonly<Record<string, number>>,
): VideoQuizEvaluation {
  const totalCount = questions.length;
  let correctCount = 0;
  const resultsByQuestionId: Record<string, boolean> = {};

  for (const q of questions) {
    const selected = selectedIndexByQuestionId[q.id];
    const isCorrect = typeof selected === 'number' && selected === q.correct_index;
    if (isCorrect) correctCount += 1;
    resultsByQuestionId[q.id] = isCorrect;
  }

  const scorePercent = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;
  return {
    correctCount,
    totalCount,
    scorePercent,
    resultsByQuestionId,
  };
}

export type ResolvedVideoEmbed =
  | { readonly kind: 'youtube'; readonly src: string }
  | { readonly kind: 'video'; readonly src: string }
  | { readonly kind: 'audio'; readonly src: string };

const YOUTUBE_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;

export function extractYouTubeVideoId(rawUrl: string | null | undefined): string | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host !== 'youtu.be' &&
    host !== 'youtube.com' &&
    host !== 'www.youtube.com' &&
    host !== 'm.youtube.com' &&
    host !== 'www.youtube-nocookie.com'
  ) {
    return null;
  }

  let videoId: string | null = null;
  if (host === 'youtu.be') {
    videoId = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
  } else if (parsed.pathname.startsWith('/watch')) {
    videoId = parsed.searchParams.get('v');
  } else if (parsed.pathname.startsWith('/embed/') || parsed.pathname.startsWith('/shorts/')) {
    videoId = parsed.pathname.split('/').filter(Boolean)[1] ?? null;
  }

  return videoId && YOUTUBE_ID_PATTERN.test(videoId) ? videoId : null;
}

export function buildYouTubeThumbnailUrl(rawUrl: string | null | undefined): string | null {
  const videoId = extractYouTubeVideoId(rawUrl);
  return videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : null;
}

export function buildYouTubeInteractiveEmbedUrl(
  rawUrl: string | null | undefined,
  origin?: string | null,
): string | null {
  const videoId = extractYouTubeVideoId(rawUrl);
  if (!videoId) return null;
  const params = new URLSearchParams({
    enablejsapi: '1',
    rel: '0',
    modestbranding: '1',
    cc_load_policy: '1',
    cc_lang_pref: 'en',
    playsinline: '1',
  });
  if (origin && /^https?:\/\//i.test(origin.trim())) {
    params.set('origin', origin.trim());
  }
  return `https://www.youtube-nocookie.com/embed/${videoId}?${params.toString()}`;
}

export function resolveVideoEmbedUrl(rawUrl: string | null | undefined): ResolvedVideoEmbed | null {
  const trimmed = rawUrl?.trim();
  if (!trimmed) return null;

  const youtubeId = extractYouTubeVideoId(trimmed);
  if (youtubeId) {
    return {
      kind: 'youtube',
      src: `https://www.youtube-nocookie.com/embed/${youtubeId}?rel=0`,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const lowerPath = parsed.pathname.toLowerCase();
  if (/\.(mp3|wav|ogg|m4a|aac)$/.test(lowerPath)) {
    return { kind: 'audio', src: parsed.toString() };
  }
  if (/\.(mp4|webm|mov|m4v)$/.test(lowerPath)) {
    return { kind: 'video', src: parsed.toString() };
  }

  return null;
}
