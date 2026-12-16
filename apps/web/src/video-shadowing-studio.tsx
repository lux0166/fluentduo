import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowBackUp,
  IconArrowLeft,
  IconArrowRight,
  IconCheck,
  IconLanguage,
  IconMicrophone,
  IconPlayerPlay,
  IconPlayerStop,
  IconRefresh,
  IconRepeat,
  IconSearch,
  IconTrash,
  IconVolume,
} from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input as ApiInput, Output } from './api';
import { ClickableTextWithLookup } from './components/word-lookup-popover';
import { errorMessage } from './copy';
import { pickVoiceForAccent } from './lib/bilingual-reading-utils';
import {
  buildShuffledOrderChips,
  evaluateDictation,
  evaluateWordOrder,
  extractSentenceOrderTokens,
  type DictationEvaluation,
  type OrderChip,
  type WordOrderEvaluation,
} from './lib/sentence-drill-utils';
import {
  VIDEO_CEFR_FILTERS,
  VIDEO_DRILL_MODES,
  VIDEO_PLAYBACK_SPEEDS,
  buildYouTubeInteractiveEmbedUrl,
  buildYouTubeThumbnailUrl,
  computeVideoModeProgressBars,
  evaluateShadowingSimilarity,
  evaluateVideoQuizAnswers,
  filterAndSortVideoDrills,
  findActiveSegmentIndex,
  formatSegmentTimestamp,
  resolveVideoEmbedUrl,
  type ShadowingSimilarityResult,
  type VideoCefrFilter,
  type VideoDrillMode,
  type VideoPlaybackSpeed,
  type VideoQuizEvaluation,
} from './lib/video-shadowing-utils';
import { Empty, LoadState, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Progress } from '@/components/ui/progress';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export type VideoDrillsListDto = Output<'/api/v1/ai-practice/video-drills'>;
export type VideoDrillItemDto = VideoDrillsListDto['items'][number];
export type VideoDrillSegmentDto = VideoDrillItemDto['segments'][number];
export type VideoDrillModeProgressDto = VideoDrillItemDto['progress_by_mode']['dictation'];
type UpdateVideoDrillProgressBody = ApiInput<
  '/api/v1/ai-practice/video-drills/{videoKey}/progress',
  'put'
>;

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

export interface VideoShadowingStudioProps {
  enrollmentId: string;
  canSaveVocab?: boolean;
  onCardSaved?: () => void;
  initialVideoKey?: string | undefined;
}

export function VideoShadowingStudio({
  enrollmentId,
  canSaveVocab = false,
  onCardSaved,
  initialVideoKey,
}: VideoShadowingStudioProps) {
  const drillsLoad = useLoad(`video-drills:${enrollmentId}`, (signal) =>
    request<VideoDrillsListDto>(
      `/ai-practice/video-drills?enrollment_id=${encodeURIComponent(enrollmentId)}`,
      { signal },
    ),
  );

  const [cefrFilter, setCefrFilter] = useState<VideoCefrFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedVideoKey, setSelectedVideoKey] = useState<string | null>(null);
  const [activeMode, setActiveMode] = useState<VideoDrillMode>('shadowing');
  const [segmentIndex, setSegmentIndex] = useState(0);
  const [playbackSpeed, setPlaybackSpeed] = useState<VideoPlaybackSpeed>(1);
  const [loopSegment, setLoopSegment] = useState(false);
  const [showViSubtitles, setShowViSubtitles] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [youtubeCurrentSec, setYoutubeCurrentSec] = useState(0);
  const [localNotice, setLocalNotice] = useState('');
  const [overrideByKey, setOverrideByKey] = useState<Record<string, VideoDrillItemDto>>({});

  // Per-segment completion sets inside active session (mode -> Set<segmentIndex>)
  const [doneByMode, setDoneByMode] = useState<Record<VideoDrillMode, number[]>>({
    dictation: [],
    shadowing: [],
    sentence_builder: [],
    comprehension: [],
  });

  // Mode 1: Dictation
  const [dictationInput, setDictationInput] = useState('');
  const [dictationResult, setDictationResult] = useState<DictationEvaluation | null>(null);

  // Mode 2: Shadowing
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [shadowingTranscript, setShadowingTranscript] = useState('');
  const [shadowingResult, setShadowingResult] = useState<ShadowingSimilarityResult | null>(null);
  const [micWarning, setMicWarning] = useState('');

  // Mode 3: Sentence builder
  const [selectedChipIds, setSelectedChipIds] = useState<string[]>([]);
  const [orderResult, setOrderResult] = useState<WordOrderEvaluation | null>(null);

  // Mode 4: Comprehension MCQ
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<VideoQuizEvaluation | null>(null);

  const progressAction = useAction();
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const youtubeStopAtRef = useRef<number | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognitionLike | null>(null);
  const pendingPlayAfterResetRef = useRef<VideoDrillSegmentDto | null>(null);
  const autoSyncedSegmentRef = useRef(false);
  const appliedInitialVideoRef = useRef<string | null>(null);
  const loopRef = useRef(loopSegment);
  loopRef.current = loopSegment;
  const speedRef = useRef(playbackSpeed);
  speedRef.current = playbackSpeed;

  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  const speechRecSupported = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognitionLike;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike;
    };
    return Boolean(win.SpeechRecognition ?? win.webkitSpeechRecognition);
  }, []);

  const rawItems = drillsLoad.result.state === 'ready' ? drillsLoad.result.data.items : [];
  const mergedItems = useMemo(
    () => rawItems.map((item) => overrideByKey[item.video_key] ?? item),
    [rawItems, overrideByKey],
  );
  const visibleClips = useMemo(() => {
    const base = filterAndSortVideoDrills(mergedItems, cefrFilter);
    const q = searchQuery.trim().toLowerCase();
    if (!q) return base;
    return base.filter((clip) => {
      const hay = `${clip.title} ${clip.title_vi ?? ''} ${clip.topic ?? ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [mergedItems, cefrFilter, searchQuery]);
  const activeClip = useMemo(
    () =>
      selectedVideoKey
        ? (mergedItems.find((item) => item.video_key === selectedVideoKey) ?? null)
        : null,
    [mergedItems, selectedVideoKey],
  );

  const safeSegmentIndex = activeClip
    ? Math.min(segmentIndex, Math.max(0, activeClip.segments.length - 1))
    : 0;
  const activeSegment = activeClip?.segments[safeSegmentIndex] ?? null;
  const activeClipRef = useRef(activeClip);
  activeClipRef.current = activeClip;
  const activeSegmentRef = useRef(activeSegment);
  activeSegmentRef.current = activeSegment;
  const safeSegmentIndexRef = useRef(safeSegmentIndex);
  safeSegmentIndexRef.current = safeSegmentIndex;

  function sendYouTubeCommand(func: string, args: unknown[] = []) {
    const win = youtubeIframeRef.current?.contentWindow;
    if (!win) return;
    try {
      win.postMessage(
        JSON.stringify({ event: 'command', func, args }),
        'https://www.youtube-nocookie.com',
      );
    } catch {
      // Ignore cross-origin postMessage errors if iframe is unmounting
    }
  }

  const expectedOrderTokens = useMemo(
    () => (activeSegment ? extractSentenceOrderTokens(activeSegment.text_en) : []),
    [activeSegment?.text_en],
  );

  const shuffledChips = useMemo<OrderChip[]>(
    () =>
      activeClip && activeSegment
        ? buildShuffledOrderChips(
            activeSegment.text_en,
            undefined,
            `${activeClip.video_key}:${safeSegmentIndex}`,
          )
        : [],
    [activeClip?.video_key, activeSegment?.text_en, safeSegmentIndex],
  );

  const selectedChips = useMemo(
    () =>
      selectedChipIds
        .map((id) => shuffledChips.find((chip) => chip.id === id))
        .filter((chip): chip is OrderChip => Boolean(chip)),
    [selectedChipIds, shuffledChips],
  );

  function stopTts() {
    utteranceRef.current = null;
    youtubeStopAtRef.current = null;
    setIsSpeaking(false);
    if (youtubeIframeRef.current) {
      sendYouTubeCommand('pauseVideo');
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancellation errors
      }
    }
  }

  function stopRecognition() {
    setIsListeningMic(false);
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    recognitionRef.current = null;
  }

  function resetSegmentInputs() {
    stopTts();
    stopRecognition();
    setDictationInput('');
    setDictationResult(null);
    setShadowingTranscript('');
    setShadowingResult(null);
    setMicWarning('');
    setSelectedChipIds([]);
    setOrderResult(null);
  }

  useEffect(() => {
    setSelectedVideoKey(null);
    setOverrideByKey({});
    setLocalNotice('');
    return () => {
      stopTts();
      stopRecognition();
    };
  }, [enrollmentId]);

  useEffect(() => {
    if (autoSyncedSegmentRef.current) {
      autoSyncedSegmentRef.current = false;
      stopRecognition();
      setDictationInput('');
      setDictationResult(null);
      setShadowingTranscript('');
      setShadowingResult(null);
      setMicWarning('');
      setSelectedChipIds([]);
      setOrderResult(null);
      return;
    }
    resetSegmentInputs();
    if (activeSegmentRef.current) {
      setYoutubeCurrentSec(activeSegmentRef.current.start_sec);
    }
    const pendingSegment = pendingPlayAfterResetRef.current;
    if (pendingSegment) {
      pendingPlayAfterResetRef.current = null;
      if (activeMode !== 'comprehension') {
        playCurrentSegment(pendingSegment);
      }
    }
  }, [selectedVideoKey, safeSegmentIndex, activeMode]);

  useEffect(() => {
    if (!initialVideoKey || appliedInitialVideoRef.current === initialVideoKey) return;
    const matched = mergedItems.find((item) => item.video_key === initialVideoKey);
    if (matched) {
      appliedInitialVideoRef.current = initialVideoKey;
      openClip(matched, 'shadowing');
    }
  }, [initialVideoKey, mergedItems]);

  useEffect(() => {
    if (mediaRef.current) {
      mediaRef.current.playbackRate = playbackSpeed;
    }
    if (youtubeIframeRef.current) {
      sendYouTubeCommand('setPlaybackRate', [playbackSpeed]);
    }
  }, [playbackSpeed]);

  useEffect(() => {
    if (typeof window === 'undefined' || !selectedVideoKey) return;
    const onMessage = (event: MessageEvent) => {
      if (
        event.origin !== 'https://www.youtube-nocookie.com' &&
        event.origin !== 'https://www.youtube.com'
      ) {
        return;
      }
      if (typeof event.data !== 'string' || !event.data.startsWith('{')) return;
      let parsed: {
        event?: string;
        info?: { currentTime?: number; playerState?: number };
      } | null = null;
      try {
        parsed = JSON.parse(event.data) as {
          event?: string;
          info?: { currentTime?: number; playerState?: number };
        };
      } catch {
        return;
      }
      if (!parsed || parsed.event !== 'infoDelivery' || !parsed.info) return;
      const { currentTime, playerState } = parsed.info;
      if (typeof playerState === 'number') {
        if (playerState === 1) {
          setIsSpeaking(true);
        } else if (playerState === 0 || playerState === 2) {
          setIsSpeaking(false);
        }
      }
      if (typeof currentTime === 'number' && Number.isFinite(currentTime)) {
        setYoutubeCurrentSec(currentTime);
        const stopAt = youtubeStopAtRef.current;
        const seg = activeSegmentRef.current;
        if (stopAt !== null && currentTime >= stopAt - 0.15) {
          if (loopRef.current && seg) {
            sendYouTubeCommand('seekTo', [seg.start_sec, true]);
            sendYouTubeCommand('playVideo');
          } else {
            youtubeStopAtRef.current = null;
            sendYouTubeCommand('pauseVideo');
            setIsSpeaking(false);
          }
          return;
        }
        const clip = activeClipRef.current;
        if (clip && stopAt === null && !loopRef.current) {
          const matchedIdx = findActiveSegmentIndex(clip.segments, currentTime);
          if (matchedIdx >= 0 && matchedIdx !== safeSegmentIndexRef.current) {
            autoSyncedSegmentRef.current = true;
            setSegmentIndex(matchedIdx);
          }
        }
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [selectedVideoKey]);

  function openClip(clip: VideoDrillItemDto, initialMode: VideoDrillMode = 'shadowing') {
    pendingPlayAfterResetRef.current = null;
    setSelectedVideoKey(clip.video_key);
    setActiveMode(initialMode);
    const resumeIdx = clip.progress_by_mode[initialMode]?.last_segment_index ?? 0;
    const clampedIdx = Math.min(resumeIdx, Math.max(0, clip.segments.length - 1));
    setSegmentIndex(clampedIdx);
    setYoutubeCurrentSec(clip.segments[clampedIdx]?.start_sec ?? 0);
    setDoneByMode({
      dictation: Array.from(
        {
          length: Math.min(
            clip.segments.length,
            clip.progress_by_mode.dictation.completed_segments,
          ),
        },
        (_, i) => i,
      ),
      shadowing: Array.from(
        {
          length: Math.min(
            clip.segments.length,
            clip.progress_by_mode.shadowing.completed_segments,
          ),
        },
        (_, i) => i,
      ),
      sentence_builder: Array.from(
        {
          length: Math.min(
            clip.segments.length,
            clip.progress_by_mode.sentence_builder.completed_segments,
          ),
        },
        (_, i) => i,
      ),
      comprehension: [],
    });
    setQuizAnswers({});
    setQuizResult(null);
    setLocalNotice('');
    progressAction.clearError();
  }

  function playCurrentSegment(overrideSegment?: VideoDrillSegmentDto) {
    const seg = overrideSegment ?? activeSegment;
    if (!seg || !activeClip) return;

    const currentEmbed = resolveVideoEmbedUrl(activeClip.source_url);
    if (currentEmbed?.kind === 'youtube' && youtubeIframeRef.current) {
      youtubeStopAtRef.current = seg.end_sec;
      setYoutubeCurrentSec(seg.start_sec);
      sendYouTubeCommand('setPlaybackRate', [speedRef.current]);
      sendYouTubeCommand('seekTo', [seg.start_sec, true]);
      sendYouTubeCommand('playVideo');
      setIsSpeaking(true);
      return;
    }

    if (mediaRef.current) {
      mediaRef.current.currentTime = seg.start_sec;
      mediaRef.current.playbackRate = speedRef.current;
      void mediaRef.current.play().catch(() => {
        // Fallback to TTS below if media playback is blocked
      });
      return;
    }

    if (!ttsSupported) return;
    stopTts();
    try {
      const utterance = new window.SpeechSynthesisUtterance(seg.text_en);
      const accentLang = activeClip.speaker_accent === 'UK' ? 'en-GB' : 'en-US';
      utterance.lang = accentLang;
      utterance.rate = speedRef.current;
      const voices =
        typeof window.speechSynthesis.getVoices === 'function'
          ? window.speechSynthesis.getVoices()
          : [];
      const voice = pickVoiceForAccent(voices, accentLang);
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (utteranceRef.current !== utterance) return;
        utteranceRef.current = null;
        if (loopRef.current) {
          window.setTimeout(() => {
            if (loopRef.current) playCurrentSegment(seg);
          }, 350);
        } else {
          setIsSpeaking(false);
        }
      };
      utterance.onerror = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setIsSpeaking(false);
        }
      };
      utteranceRef.current = utterance;
      setIsSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      setIsSpeaking(false);
    }
  }

  function persistVideoProgress(
    clip: VideoDrillItemDto,
    mode: VideoDrillMode,
    completedCount: number,
    totalCount: number,
    scorePct: number | null,
    lastSegIndex: number,
  ) {
    const safeTotal = Math.max(1, totalCount);
    const safeCompleted = Math.min(safeTotal, Math.max(0, completedCount));
    const body: UpdateVideoDrillProgressBody = {
      enrollment_id: enrollmentId,
      mode,
      completed_segments: safeCompleted,
      total_segments: safeTotal,
      ...(scorePct !== null ? { score_pct: Math.min(100, Math.max(0, Math.round(scorePct))) } : {}),
      last_segment_index: Math.max(0, lastSegIndex),
    };

    void progressAction.run(
      async () => {
        const updatedProgress = await progressAction.send<VideoDrillModeProgressDto>(
          `/ai-practice/video-drills/${encodeURIComponent(clip.video_key)}/progress`,
          { method: 'PUT', body },
          true,
        );
        setOverrideByKey((prev) => {
          const base = prev[clip.video_key] ?? clip;
          return {
            ...prev,
            [clip.video_key]: {
              ...base,
              progress_by_mode: {
                ...base.progress_by_mode,
                [mode]: updatedProgress ?? {
                  ...base.progress_by_mode[mode],
                  completed_segments: Math.max(
                    base.progress_by_mode[mode].completed_segments,
                    safeCompleted,
                  ),
                  total_segments: safeTotal,
                  best_score_pct:
                    scorePct !== null
                      ? Math.max(base.progress_by_mode[mode].best_score_pct ?? 0, scorePct)
                      : base.progress_by_mode[mode].best_score_pct,
                  last_segment_index: lastSegIndex,
                  attempts_count: base.progress_by_mode[mode].attempts_count + 1,
                },
              },
            },
          };
        });
      },
      (caught) => errorMessage(caught),
    );
  }

  function recordSegmentCompletion(mode: VideoDrillMode, scorePct: number) {
    if (!activeClip) return;
    const prevSet = new Set(doneByMode[mode]);
    prevSet.add(safeSegmentIndex);
    const nextList = [...prevSet].sort((a, b) => a - b);
    setDoneByMode((prev) => ({ ...prev, [mode]: nextList }));
    const completed = Math.max(
      nextList.length,
      activeClip.progress_by_mode[mode].completed_segments,
    );
    persistVideoProgress(
      activeClip,
      mode,
      completed,
      activeClip.segments.length,
      scorePct,
      safeSegmentIndex,
    );
  }

  function handleCheckDictation(event: React.FormEvent) {
    event.preventDefault();
    if (!activeSegment) return;
    const evaluation = evaluateDictation(activeSegment.text_en, dictationInput);
    setDictationResult(evaluation);
    if (evaluation.accuracyPercent >= 70) {
      recordSegmentCompletion('dictation', evaluation.accuracyPercent);
    }
  }

  function toggleShadowingMic() {
    if (!activeClip || !activeSegment) return;
    if (isListeningMic) {
      stopRecognition();
      return;
    }
    setMicWarning('');
    stopTts();

    const win = window as unknown as {
      SpeechRecognition?: new () => BrowserSpeechRecognitionLike;
      webkitSpeechRecognition?: new () => BrowserSpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition ?? win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setMicWarning(
        'Trình duyệt chưa hỗ trợ nhận diện giọng nói trực tiếp. Bạn có thể gõ lại câu vừa nói hoặc dùng nút Tự xác nhận bên dưới.',
      );
      return;
    }

    try {
      const rec = new SpeechRec();
      rec.lang = activeClip.speaker_accent === 'UK' ? 'en-GB' : 'en-US';
      rec.continuous = false;
      rec.interimResults = true;
      let bestPassingScore: number | null = null;
      let persistedForUtterance = false;
      rec.onresult = (event) => {
        let combined = '';
        let hasFinal = false;
        for (let i = 0; i < event.results.length; i += 1) {
          const entry = event.results[i];
          if (entry?.isFinal) hasFinal = true;
          combined += `${entry?.[0]?.transcript ?? ''} `;
        }
        const cleaned = combined.trim();
        setShadowingTranscript(cleaned);
        if (cleaned) {
          const sim = evaluateShadowingSimilarity(activeSegment.text_en, cleaned);
          setShadowingResult(sim);
          if (sim.isPassed) {
            bestPassingScore = Math.max(bestPassingScore ?? 0, sim.similarityPercent);
            if (hasFinal && !persistedForUtterance) {
              persistedForUtterance = true;
              recordSegmentCompletion('shadowing', bestPassingScore);
            }
          }
        }
      };
      rec.onerror = () => {
        setIsListeningMic(false);
        setMicWarning(
          'Không thu được giọng nói từ micro. Hãy kiểm tra quyền micro hoặc dùng nút Tự xác nhận.',
        );
      };
      rec.onend = () => {
        setIsListeningMic(false);
        recognitionRef.current = null;
        if (!persistedForUtterance && bestPassingScore !== null) {
          persistedForUtterance = true;
          recordSegmentCompletion('shadowing', bestPassingScore);
        }
      };
      recognitionRef.current = rec;
      setIsListeningMic(true);
      rec.start();
    } catch {
      setIsListeningMic(false);
      setMicWarning('Không thể khởi động micro. Bạn có thể tự đánh giá hoặc nhập câu vừa nói.');
    }
  }

  function handleCheckShadowingManual() {
    if (!activeSegment) return;
    const sim = evaluateShadowingSimilarity(activeSegment.text_en, shadowingTranscript);
    setShadowingResult(sim);
    if (sim.isPassed) {
      recordSegmentCompletion('shadowing', sim.similarityPercent);
    }
  }

  function handleShadowingSelfCheck() {
    if (!activeSegment) return;
    const sim = evaluateShadowingSimilarity(activeSegment.text_en, activeSegment.text_en);
    setShadowingResult(sim);
    recordSegmentCompletion('shadowing', 100);
    setLocalNotice('Đã ghi nhận hoàn thành lượt Shadowing cho đoạn này.');
  }

  function handleCheckSentenceBuilder() {
    if (!activeSegment || selectedChips.length === 0) return;
    const evaluation = evaluateWordOrder(
      expectedOrderTokens,
      selectedChips.map((chip) => chip.text),
    );
    setOrderResult(evaluation);
    if (evaluation.isCorrect) {
      recordSegmentCompletion('sentence_builder', 100);
    }
  }

  function handleSubmitQuiz() {
    if (!activeClip || activeClip.questions.length === 0) return;
    const evaluation = evaluateVideoQuizAnswers(activeClip.questions, quizAnswers);
    setQuizResult(evaluation);
    persistVideoProgress(
      activeClip,
      'comprehension',
      evaluation.correctCount,
      evaluation.totalCount,
      evaluation.scorePercent,
      safeSegmentIndex,
    );
  }

  if (drillsLoad.result.state !== 'ready') {
    return (
      <Card
        className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none"
        data-testid="video-shadowing-studio"
      >
        <CardContent className="p-5 sm:p-6">
          <LoadState
            {...(drillsLoad.result.state === 'error' && {
              message: drillsLoad.result.message,
              retry: drillsLoad.reload,
            })}
          />
        </CardContent>
      </Card>
    );
  }

  if (activeClip && activeSegment) {
    const embed = resolveVideoEmbedUrl(activeClip.source_url);
    const interactiveYoutubeSrc =
      embed?.kind === 'youtube'
        ? buildYouTubeInteractiveEmbedUrl(
            activeClip.source_url,
            typeof window !== 'undefined' ? window.location.origin : null,
          )
        : null;
    const modeBars = computeVideoModeProgressBars(
      activeClip.progress_by_mode,
      activeClip.segments.length,
      activeClip.questions.length,
    );
    const hideCurrentTranscriptText =
      (activeMode === 'dictation' && !dictationResult) ||
      (activeMode === 'sentence_builder' && !orderResult);
    const completedInActiveMode = doneByMode[activeMode].length;

    return (
      <section
        className="flex min-w-0 flex-col gap-2.5"
        aria-label="Luyện nghe và Shadowing theo video"
        data-testid="video-drill-player"
      >
        {localNotice && <Notice>{localNotice}</Notice>}
        {progressAction.error && <Notice error>{progressAction.error}</Notice>}

        <Card className="rounded-2xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none">
          <CardContent className="flex min-w-0 flex-col gap-3 p-3 sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  className="shrink-0 rounded-full"
                  data-testid="video-back-btn"
                  onClick={() => {
                    pendingPlayAfterResetRef.current = null;
                    stopTts();
                    stopRecognition();
                    setSelectedVideoKey(null);
                  }}
                >
                  <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                  <span>Danh sách video</span>
                </Button>
                <div className="min-w-0">
                  <h2 className="m-0 text-sm font-semibold leading-tight tracking-tight text-foreground sm:text-[15px]">
                    {activeClip.title}
                  </h2>
                  <p className="m-0 text-[11px] leading-tight text-muted-foreground">
                    {activeClip.title_vi}
                    {activeClip.topic ? ` · ${activeClip.topic}` : ''}
                    {activeClip.teacher_note ? ` · GV: ${activeClip.teacher_note}` : ''}
                  </p>
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                <Badge variant="outline" className="text-[11px]">
                  {activeClip.cefr_level}
                </Badge>
                <Badge variant="secondary" className="text-[11px]">
                  {activeClip.speaker_accent}
                </Badge>
                <Badge variant="outline" className="text-[11px] tabular-nums">
                  {formatSegmentTimestamp(activeClip.duration_seconds)}
                </Badge>
                {activeClip.is_teacher_assigned && (
                  <Badge
                    variant="warning"
                    className="text-[11px]"
                    data-testid="video-teacher-assigned-badge"
                  >
                    Giáo viên giao
                  </Badge>
                )}
                {!embed && (
                  <Badge
                    variant="outline"
                    className="text-[11px]"
                    data-testid="video-audio-sample-badge"
                  >
                    Audio mẫu kèm phụ đề đồng bộ
                  </Badge>
                )}
              </div>
            </div>

            <div
              role="tablist"
              aria-label="4 chế độ luyện video"
              data-testid="video-mode-tabs"
              className="grid grid-cols-2 gap-1 rounded-xl border border-border/80 bg-muted/60 p-1 sm:grid-cols-4"
            >
              {VIDEO_DRILL_MODES.map((m) => {
                const selected = activeMode === m.id;
                const bar = modeBars.find((b) => b.mode === m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    data-testid={`video-mode-tab-${m.id}`}
                    onClick={() => setActiveMode(m.id)}
                    className={cn(
                      'inline-flex min-h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      selected
                        ? 'border-border bg-card text-foreground shadow-2xs'
                        : 'border-transparent bg-transparent text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <span>{m.label}</span>
                    {bar && <span className="tabular-nums opacity-70">{bar.valueLabel}</span>}
                  </button>
                );
              })}
            </div>

            <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_310px] xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="flex min-w-0 flex-col gap-2.5">
                {embed?.kind === 'youtube' && interactiveYoutubeSrc && (
                  <div
                    className="flex h-[240px] w-full items-center justify-center overflow-hidden rounded-xl border border-border bg-black sm:h-[280px] xl:h-[310px]"
                    data-testid="video-youtube-embed"
                  >
                    <iframe
                      key={activeClip.video_key}
                      ref={youtubeIframeRef}
                      src={interactiveYoutubeSrc}
                      title={activeClip.title}
                      className="aspect-video h-full max-w-full border-0"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                      onLoad={() => {
                        const win = youtubeIframeRef.current?.contentWindow;
                        if (!win) return;
                        try {
                          win.postMessage(
                            JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }),
                            'https://www.youtube-nocookie.com',
                          );
                          win.postMessage(
                            JSON.stringify({
                              event: 'command',
                              func: 'addEventListener',
                              args: ['onStateChange'],
                            }),
                            'https://www.youtube-nocookie.com',
                          );
                        } catch {
                          // Ignore handshake failure in headless environments
                        }
                      }}
                    />
                  </div>
                )}

                {embed?.kind === 'video' && (
                  <video
                    ref={(el) => {
                      mediaRef.current = el;
                    }}
                    controls
                    src={embed.src}
                    className="max-h-72 w-full rounded-xl border border-border bg-black"
                    onTimeUpdate={(event) => {
                      const t = event.currentTarget.currentTime;
                      if (loopRef.current && t >= activeSegment.end_sec) {
                        event.currentTarget.currentTime = activeSegment.start_sec;
                        return;
                      }
                      const idx = findActiveSegmentIndex(activeClip.segments, t);
                      if (idx >= 0 && idx !== safeSegmentIndex && !loopRef.current) {
                        setSegmentIndex(idx);
                      }
                    }}
                  />
                )}

                {embed?.kind === 'audio' && (
                  <audio
                    ref={(el) => {
                      mediaRef.current = el;
                    }}
                    controls
                    src={embed.src}
                    className="w-full"
                    onTimeUpdate={(event) => {
                      const t = event.currentTarget.currentTime;
                      if (loopRef.current && t >= activeSegment.end_sec) {
                        event.currentTarget.currentTime = activeSegment.start_sec;
                      }
                    }}
                  />
                )}

                {activeMode !== 'comprehension' && (
                  <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-border/75 bg-muted/25 px-2 py-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        className="rounded-full"
                        aria-label="Câu trước"
                        disabled={safeSegmentIndex === 0}
                        onClick={() => {
                          const prevIdx = Math.max(0, safeSegmentIndex - 1);
                          const prevSeg = activeClip.segments[prevIdx];
                          pendingPlayAfterResetRef.current = prevSeg ?? null;
                          setSegmentIndex(prevIdx);
                        }}
                      >
                        <IconArrowLeft aria-hidden="true" />
                      </Button>

                      <Button
                        type="button"
                        size="xs"
                        variant={isSpeaking ? 'default' : 'outline'}
                        className="rounded-full"
                        data-testid="video-play-segment-btn"
                        onClick={() => {
                          if (isSpeaking) stopTts();
                          else playCurrentSegment();
                        }}
                      >
                        {isSpeaking ? (
                          <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                        ) : (
                          <IconVolume data-icon="inline-start" aria-hidden="true" />
                        )}
                        <span>
                          {isSpeaking
                            ? 'Dừng phát'
                            : `Nghe câu ${safeSegmentIndex + 1}/${activeClip.segments.length}`}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        size="icon-sm"
                        variant="outline"
                        className="rounded-full"
                        aria-label="Câu tiếp theo"
                        disabled={safeSegmentIndex >= activeClip.segments.length - 1}
                        onClick={() => {
                          const nextIdx = Math.min(
                            activeClip.segments.length - 1,
                            safeSegmentIndex + 1,
                          );
                          const nextSeg = activeClip.segments[nextIdx];
                          pendingPlayAfterResetRef.current = nextSeg ?? null;
                          setSegmentIndex(nextIdx);
                        }}
                      >
                        <IconArrowRight aria-hidden="true" />
                      </Button>

                      <Button
                        type="button"
                        size="xs"
                        variant={loopSegment ? 'secondary' : 'outline'}
                        aria-pressed={loopSegment}
                        className="rounded-full"
                        data-testid="video-loop-toggle"
                        onClick={() => setLoopSegment((prev) => !prev)}
                      >
                        <IconRepeat data-icon="inline-start" aria-hidden="true" />
                        <span>{loopSegment ? 'Đang lặp' : 'Lặp câu'}</span>
                      </Button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground tabular-nums">
                        {formatSegmentTimestamp(
                          embed?.kind === 'youtube' ? youtubeCurrentSec : activeSegment.start_sec,
                        )}{' '}
                        / {formatSegmentTimestamp(activeClip.duration_seconds)}
                      </span>
                      <div
                        role="group"
                        aria-label="Chọn tốc độ nghe"
                        data-testid="video-speed-controls"
                        className="inline-flex items-center gap-0.5 rounded-full border border-border bg-card p-0.5"
                      >
                        {VIDEO_PLAYBACK_SPEEDS.map((speed) => {
                          const active = playbackSpeed === speed;
                          return (
                            <button
                              key={speed}
                              type="button"
                              aria-pressed={active}
                              data-testid={`video-speed-${speed}`}
                              onClick={() => setPlaybackSpeed(speed)}
                              className={cn(
                                'inline-flex min-h-7 min-w-9 cursor-pointer items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums transition-colors',
                                active
                                  ? 'bg-primary text-primary-foreground'
                                  : 'text-muted-foreground hover:text-foreground',
                              )}
                            >
                              {speed}x
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
                {activeMode === 'dictation' && (
                  <form
                    className="flex flex-col gap-2"
                    onSubmit={handleCheckDictation}
                    data-testid="video-mode-dictation"
                  >
                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="video-dictation-input"
                        className="text-xs font-semibold text-foreground"
                      >
                        Chép lại đoạn {safeSegmentIndex + 1} (
                        {formatSegmentTimestamp(activeSegment.start_sec)} –{' '}
                        {formatSegmentTimestamp(activeSegment.end_sec)})
                      </label>
                      <Textarea
                        id="video-dictation-input"
                        rows={2}
                        maxLength={500}
                        value={dictationInput}
                        data-testid="video-dictation-input"
                        onChange={(event) => setDictationInput(event.target.value)}
                        placeholder="Nhập câu tiếng Anh bạn nghe được..."
                        className="min-h-14 py-1.5 text-xs"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="submit"
                        size="xs"
                        className="rounded-full px-3"
                        disabled={!dictationInput.trim()}
                        data-testid="video-dictation-check-btn"
                      >
                        <IconCheck data-icon="inline-start" aria-hidden="true" />
                        <span>Kiểm tra</span>
                      </Button>
                      {dictationResult && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="rounded-full px-3"
                          onClick={() => {
                            setDictationInput('');
                            setDictationResult(null);
                          }}
                        >
                          Làm lại
                        </Button>
                      )}
                    </div>

                    {dictationResult && (
                      <div className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3">
                        <Badge
                          variant={
                            dictationResult.isExact
                              ? 'success'
                              : dictationResult.accuracyPercent >= 70
                                ? 'warning'
                                : 'destructive'
                          }
                          className="w-fit text-[11px] tabular-nums"
                        >
                          Khớp {dictationResult.accuracyPercent}% ({dictationResult.matchedCount}/
                          {dictationResult.expectedCount} từ)
                        </Badge>
                        <div className="flex flex-wrap gap-1" aria-label="Đối chiếu từng từ">
                          {dictationResult.tokens.map((tok, idx) => {
                            if (tok.status === 'correct') {
                              return (
                                <span
                                  key={`vd-${idx}`}
                                  className="rounded-md border border-status-success-border bg-status-success-bg px-1.5 py-0.5 text-[11px] font-medium text-status-success-fg"
                                >
                                  {tok.expected}
                                </span>
                              );
                            }
                            if (tok.status === 'missing') {
                              return (
                                <span
                                  key={`vd-${idx}`}
                                  className="rounded-md border border-dashed border-status-warning-border bg-status-warning-bg px-1.5 py-0.5 text-[11px] font-medium text-status-warning-fg"
                                >
                                  +{tok.expected}
                                </span>
                              );
                            }
                            if (tok.status === 'substituted') {
                              return (
                                <span
                                  key={`vd-${idx}`}
                                  className="inline-flex items-center gap-1 rounded-md border border-status-danger-border bg-status-danger-bg px-1.5 py-0.5 text-[11px] font-medium text-status-danger-fg"
                                >
                                  <span className="line-through">{tok.actual}</span>
                                  <span aria-hidden="true">→</span>
                                  <span className="font-semibold text-foreground">
                                    {tok.expected}
                                  </span>
                                </span>
                              );
                            }
                            return (
                              <span
                                key={`vd-${idx}`}
                                className="rounded-md border border-status-danger-border bg-status-danger-bg px-1.5 py-0.5 text-[11px] font-medium text-status-danger-fg line-through"
                              >
                                {tok.actual}
                              </span>
                            );
                          })}
                        </div>
                        <div className="flex flex-col gap-0.5 border-t border-border/70 pt-2 text-xs">
                          <p className="m-0 font-medium text-foreground">
                            <ClickableTextWithLookup
                              text={activeSegment.text_en}
                              enrollmentId={canSaveVocab ? enrollmentId : null}
                              skill="listening"
                              sourceLabel={activeClip.title_vi || activeClip.title}
                              onWordSaved={() => {
                                setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                                onCardSaved?.();
                              }}
                            />
                          </p>
                          <p className="m-0 text-[11px] text-muted-foreground">
                            {activeSegment.text_vi}
                          </p>
                        </div>
                      </div>
                    )}
                  </form>
                )}

                {activeMode === 'shadowing' && (
                  <div className="flex flex-col gap-2" data-testid="video-mode-shadowing">
                    <div className="flex flex-col gap-1 rounded-xl border border-border bg-card px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                          Đoạn {safeSegmentIndex + 1}/{activeClip.segments.length} (
                          {formatSegmentTimestamp(activeSegment.start_sec)} –{' '}
                          {formatSegmentTimestamp(activeSegment.end_sec)})
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          className="h-6 px-2 text-[11px]"
                          onClick={() => setShowViSubtitles((prev) => !prev)}
                        >
                          {showViSubtitles ? 'Ẩn nghĩa Việt' : 'Hiện nghĩa Việt'}
                        </Button>
                      </div>

                      <p className="m-0 text-sm font-medium leading-snug text-foreground">
                        <ClickableTextWithLookup
                          text={activeSegment.text_en}
                          enrollmentId={canSaveVocab ? enrollmentId : null}
                          skill="speaking"
                          sourceLabel={activeClip.title_vi || activeClip.title}
                          highlightWords={activeSegment.focus_words}
                          onWordSaved={() => {
                            setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                            onCardSaved?.();
                          }}
                        />
                      </p>

                      {showViSubtitles && (
                        <p className="m-0 text-[11px] text-muted-foreground">
                          {activeSegment.text_vi}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant={isListeningMic ? 'destructive' : 'default'}
                        className="rounded-full px-3"
                        data-testid="video-shadowing-record-btn"
                        onClick={toggleShadowingMic}
                      >
                        {isListeningMic ? (
                          <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                        ) : (
                          <IconMicrophone data-icon="inline-start" aria-hidden="true" />
                        )}
                        <span>
                          {isListeningMic
                            ? 'Dừng Shadowing'
                            : speechRecSupported
                              ? 'Bắt đầu Shadowing'
                              : 'Shadowing (Micro)'}
                        </span>
                      </Button>

                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="rounded-full px-3"
                        onClick={() => playCurrentSegment()}
                      >
                        <IconPlayerPlay data-icon="inline-start" aria-hidden="true" />
                        <span>Nghe lại đoạn</span>
                      </Button>

                      <Button
                        type="button"
                        size="xs"
                        variant="secondary"
                        className="rounded-full px-3"
                        data-testid="video-shadowing-selfcheck-btn"
                        onClick={handleShadowingSelfCheck}
                      >
                        <IconCheck data-icon="inline-start" aria-hidden="true" />
                        <span>Đã Shadowing trôi chảy</span>
                      </Button>
                    </div>

                    {micWarning && (
                      <p className="m-0 text-[11px] text-status-warning-fg" role="status">
                        {micWarning}
                      </p>
                    )}

                    <div className="flex flex-col gap-1">
                      <label
                        htmlFor="video-shadowing-transcript"
                        className="text-[11px] font-semibold text-muted-foreground"
                      >
                        Bản ghi lời bạn vừa đọc (tự điền từ micro hoặc nhập để đối chiếu)
                      </label>
                      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end">
                        <Textarea
                          id="video-shadowing-transcript"
                          rows={1}
                          maxLength={500}
                          value={shadowingTranscript}
                          data-testid="video-shadowing-transcript"
                          onChange={(event) => setShadowingTranscript(event.target.value)}
                          placeholder="Lời bạn đọc sẽ hiện ở đây..."
                          className="min-h-9 flex-1 py-1.5 text-xs"
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="h-9 shrink-0 rounded-full px-3"
                          disabled={!shadowingTranscript.trim()}
                          data-testid="video-shadowing-eval-btn"
                          onClick={handleCheckShadowingManual}
                        >
                          Chấm độ khớp lời nói
                        </Button>
                      </div>
                    </div>

                    {shadowingResult && (
                      <div
                        className="flex flex-col gap-2 rounded-xl border border-border bg-card p-3"
                        data-testid="video-shadowing-result"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <Badge
                            variant={shadowingResult.isPassed ? 'success' : 'warning'}
                            className="text-[11px] tabular-nums"
                          >
                            Khớp từ: {shadowingResult.similarityPercent}% (
                            {shadowingResult.matchedCount}/{shadowingResult.expectedCount} từ)
                          </Badge>
                          <span className="text-[11px] text-muted-foreground">
                            {shadowingResult.verdictVi}
                          </span>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {shadowingResult.tokens.map((tok, idx) => (
                            <span
                              key={`sh-${idx}`}
                              className={cn(
                                'rounded-md border px-1.5 py-0.5 text-[11px] font-medium',
                                tok.status === 'correct'
                                  ? 'border-status-success-border bg-status-success-bg text-status-success-fg'
                                  : tok.status === 'missing'
                                    ? 'border-dashed border-status-warning-border bg-status-warning-bg text-status-warning-fg'
                                    : 'border-status-danger-border bg-status-danger-bg text-status-danger-fg',
                              )}
                            >
                              {tok.expected ?? tok.actual}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeMode === 'sentence_builder' && (
                  <div className="flex flex-col gap-2" data-testid="video-mode-sentence-builder">
                    <div className="rounded-xl border border-border/75 bg-muted/25 px-3 py-2">
                      <span className="block text-[11px] font-semibold text-muted-foreground">
                        Nghĩa đoạn {safeSegmentIndex + 1}
                      </span>
                      <p className="mt-0.5 mb-0 text-xs font-medium text-foreground">
                        {activeSegment.text_vi}
                      </p>
                    </div>

                    <div className="flex flex-col gap-1">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="text-[11px] font-semibold text-foreground tabular-nums">
                          Câu đang xếp ({selectedChips.length}/{expectedOrderTokens.length})
                        </span>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="rounded-full"
                            disabled={selectedChipIds.length === 0}
                            onClick={() => {
                              setSelectedChipIds((prev) => prev.slice(0, -1));
                              setOrderResult(null);
                            }}
                          >
                            <IconArrowBackUp data-icon="inline-start" aria-hidden="true" />
                            <span>Hoàn tác</span>
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            className="rounded-full"
                            disabled={selectedChipIds.length === 0}
                            onClick={() => {
                              setSelectedChipIds([]);
                              setOrderResult(null);
                            }}
                          >
                            <IconTrash data-icon="inline-start" aria-hidden="true" />
                            <span>Xóa hết</span>
                          </Button>
                        </div>
                      </div>

                      <div
                        className="flex min-h-12 flex-wrap items-center gap-1.5 rounded-xl border border-dashed border-border bg-card p-2.5"
                        aria-label="Các từ đã xếp"
                      >
                        {selectedChips.length === 0 ? (
                          <span className="text-[11px] text-muted-foreground">
                            Chạm từng từ bên dưới theo đúng thứ tự câu nghe được.
                          </span>
                        ) : (
                          selectedChips.map((chip, idx) => {
                            const slot = orderResult?.slotResults[idx];
                            return (
                              <button
                                key={chip.id}
                                type="button"
                                onClick={() => {
                                  setSelectedChipIds((prev) => prev.filter((id) => id !== chip.id));
                                  setOrderResult(null);
                                }}
                                className={cn(
                                  'inline-flex min-h-8 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium transition-colors',
                                  slot
                                    ? slot.isCorrect
                                      ? 'border-status-success-border bg-status-success-bg text-status-success-fg'
                                      : 'border-status-danger-border bg-status-danger-bg text-status-danger-fg'
                                    : 'border-primary/40 bg-secondary text-secondary-foreground hover:bg-accent',
                                )}
                              >
                                {chip.text}
                              </button>
                            );
                          })
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kho từ để xếp">
                      {shuffledChips.map((chip) => {
                        const used = selectedChipIds.includes(chip.id);
                        return (
                          <button
                            key={chip.id}
                            type="button"
                            disabled={used}
                            onClick={() => {
                              if (used) return;
                              setSelectedChipIds((prev) => [...prev, chip.id]);
                              setOrderResult(null);
                            }}
                            className={cn(
                              'inline-flex min-h-8 cursor-pointer items-center rounded-lg border px-2.5 text-xs font-medium transition-colors',
                              used
                                ? 'cursor-default border-border/50 bg-muted/40 text-muted-foreground opacity-45'
                                : 'border-border bg-card text-foreground hover:bg-accent',
                            )}
                          >
                            {chip.text}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        className="rounded-full px-3"
                        disabled={selectedChips.length !== expectedOrderTokens.length}
                        data-testid="video-order-check-btn"
                        onClick={handleCheckSentenceBuilder}
                      >
                        <IconCheck data-icon="inline-start" aria-hidden="true" />
                        <span>Kiểm tra thứ tự</span>
                      </Button>
                    </div>

                    {orderResult && (
                      <div className="flex flex-col gap-1.5 rounded-xl border border-border bg-card p-3">
                        <Badge
                          variant={orderResult.isCorrect ? 'success' : 'warning'}
                          className="w-fit text-[11px] tabular-nums"
                        >
                          {orderResult.isCorrect
                            ? 'Xếp câu chính xác 100%'
                            : `Đúng ${orderResult.accuracyPercent}% vị trí`}
                        </Badge>
                        <p className="m-0 text-xs font-medium text-foreground">
                          {activeSegment.text_en}
                        </p>
                      </div>
                    )}
                  </div>
                )}

                {activeMode === 'comprehension' && (
                  <div className="flex flex-col gap-2.5" data-testid="video-mode-comprehension">
                    {activeClip.questions.length === 0 ? (
                      <Empty>Video này chưa có câu hỏi trắc nghiệm hiểu bài.</Empty>
                    ) : (
                      <>
                        {activeClip.questions.map((question, qIdx) => {
                          const selectedIdx = quizAnswers[question.id];
                          const isCorrect = quizResult?.resultsByQuestionId[question.id];
                          return (
                            <div
                              key={question.id}
                              className="flex flex-col gap-2 rounded-xl border border-border/80 bg-card p-3"
                            >
                              <div className="flex flex-col gap-0.5">
                                <span className="text-xs font-semibold text-foreground">
                                  Câu {qIdx + 1}: {question.prompt_en}
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {question.prompt_vi}
                                </span>
                              </div>
                              <div
                                className="flex flex-col gap-1.5"
                                role="radiogroup"
                                aria-label={`Câu ${qIdx + 1}`}
                              >
                                {question.options.map((opt, optIdx) => {
                                  const picked = selectedIdx === optIdx;
                                  return (
                                    <button
                                      key={optIdx}
                                      type="button"
                                      role="radio"
                                      aria-checked={picked}
                                      onClick={() => {
                                        setQuizAnswers((prev) => ({
                                          ...prev,
                                          [question.id]: optIdx,
                                        }));
                                        setQuizResult(null);
                                      }}
                                      className={cn(
                                        'flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs transition-colors',
                                        picked
                                          ? 'border-primary bg-primary/10 font-semibold text-foreground'
                                          : 'border-border bg-background text-foreground hover:bg-muted/50',
                                      )}
                                    >
                                      <span className="font-semibold text-muted-foreground">
                                        {String.fromCharCode(65 + optIdx)}.
                                      </span>
                                      <span>{opt}</span>
                                    </button>
                                  );
                                })}
                              </div>
                              {quizResult && (
                                <p
                                  className={cn(
                                    'm-0 rounded-lg border px-2.5 py-1.5 text-[11px]',
                                    isCorrect
                                      ? 'border-status-success-border bg-status-success-bg/60 text-foreground'
                                      : 'border-status-danger-border bg-status-danger-bg/60 text-foreground',
                                  )}
                                >
                                  <strong>{isCorrect ? 'Chính xác. ' : 'Chưa đúng. '}</strong>
                                  {question.explanation_vi}
                                </p>
                              )}
                            </div>
                          );
                        })}

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {quizResult ? (
                            <Badge
                              variant={quizResult.scorePercent >= 70 ? 'success' : 'warning'}
                              className="text-[11px] tabular-nums"
                            >
                              Kết quả: {quizResult.correctCount}/{quizResult.totalCount} (
                              {quizResult.scorePercent}%)
                            </Badge>
                          ) : (
                            <span />
                          )}
                          <Button
                            type="button"
                            size="xs"
                            className="rounded-full px-3"
                            disabled={
                              progressAction.busy ||
                              Object.keys(quizAnswers).length < activeClip.questions.length
                            }
                            data-testid="video-quiz-submit-btn"
                            onClick={handleSubmitQuiz}
                          >
                            <IconCheck data-icon="inline-start" aria-hidden="true" />
                            <span>Nộp bài trắc nghiệm</span>
                          </Button>
                        </div>
                      </>
                    )}
                  </div>
                )}

                {activeMode !== 'comprehension' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-full"
                      disabled={safeSegmentIndex === 0}
                      onClick={() => setSegmentIndex((idx) => Math.max(0, idx - 1))}
                    >
                      <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                      <span>Đoạn trước</span>
                    </Button>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      className="rounded-full"
                      disabled={safeSegmentIndex >= activeClip.segments.length - 1}
                      data-testid="video-next-segment-btn"
                      onClick={() =>
                        setSegmentIndex((idx) => Math.min(activeClip.segments.length - 1, idx + 1))
                      }
                    >
                      <span>Đoạn tiếp</span>
                      <IconArrowRight data-icon="inline-end" aria-hidden="true" />
                    </Button>
                  </div>
                )}
              </div>

              <aside
                aria-label="Phụ đề đồng bộ theo đoạn"
                data-testid="video-synced-transcript"
                className="flex flex-col gap-2 rounded-xl border border-border/80 bg-muted/20 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs font-semibold text-foreground">Bản chép lời</span>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {activeMode === 'comprehension'
                        ? `${activeClip.segments.length} câu phụ đề`
                        : `${completedInActiveMode}/${activeClip.segments.length} câu xong`}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="xs"
                    variant={showViSubtitles ? 'secondary' : 'outline'}
                    aria-pressed={showViSubtitles}
                    className="rounded-full px-2.5"
                    onClick={() => setShowViSubtitles((prev) => !prev)}
                  >
                    <IconLanguage data-icon="inline-start" aria-hidden="true" />
                    <span>Bản dịch</span>
                  </Button>
                </div>
                <ol className="m-0 flex max-h-[480px] list-none flex-col gap-1 overflow-y-auto p-0 xl:max-h-[520px]">
                  {activeClip.segments.map((seg, idx) => {
                    const isCurrent = idx === safeSegmentIndex;
                    const isDone = doneByMode[activeMode].includes(idx);
                    return (
                      <li key={`${seg.start_sec}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => {
                            if (idx === safeSegmentIndex) {
                              if (activeMode !== 'comprehension') {
                                playCurrentSegment(seg);
                              }
                            } else {
                              pendingPlayAfterResetRef.current =
                                activeMode !== 'comprehension' ? seg : null;
                              setSegmentIndex(idx);
                            }
                          }}
                          className={cn(
                            'flex min-h-10 w-full cursor-pointer flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors',
                            isCurrent
                              ? 'border-primary/50 bg-primary/10 text-foreground shadow-2xs'
                              : 'border-transparent bg-transparent text-muted-foreground hover:bg-card/80 hover:text-foreground',
                          )}
                        >
                          <div className="flex items-center justify-between gap-2 tabular-nums">
                            <span
                              className={cn(
                                'font-semibold',
                                isCurrent ? 'text-primary' : 'text-muted-foreground',
                              )}
                            >
                              {formatSegmentTimestamp(seg.start_sec)} · #{idx + 1}
                            </span>
                            {isDone && (
                              <IconCheck
                                size={13}
                                className="shrink-0 text-status-success-fg"
                                aria-hidden="true"
                              />
                            )}
                          </div>
                          <span className="leading-snug text-foreground">
                            {isCurrent && hideCurrentTranscriptText
                              ? 'Đang ẩn để bạn tự nghe và trả lời'
                              : seg.text_en}
                          </span>
                          {showViSubtitles && !(isCurrent && hideCurrentTranscriptText) && (
                            <span className="text-xs leading-snug text-muted-foreground">
                              {seg.text_vi}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </aside>
            </div>
          </CardContent>
        </Card>
      </section>
    );
  }

  return (
    <section
      className="flex min-w-0 flex-col gap-3"
      aria-label="Video luyện nghe và Shadowing"
      data-testid="video-shadowing-studio"
    >
      {localNotice && <Notice>{localNotice}</Notice>}

      <Card className="rounded-2xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none">
        <CardContent className="flex min-w-0 flex-col gap-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="m-0 text-sm font-semibold tracking-tight text-foreground">
              Kho video theo trình độ
            </h2>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="rounded-full"
              onClick={drillsLoad.reload}
            >
              <IconRefresh data-icon="inline-start" aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div
              role="group"
              aria-label="Lọc video theo trình độ CEFR"
              data-testid="video-cefr-filter"
              className="flex flex-wrap items-center gap-1"
            >
              {VIDEO_CEFR_FILTERS.map((item) => {
                const active = cefrFilter === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={active}
                    data-testid={`video-cefr-${item.id}`}
                    onClick={() => setCefrFilter(item.id)}
                    className={cn(
                      'inline-flex min-h-9 min-w-10 cursor-pointer items-center justify-center rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      active
                        ? 'border-primary bg-primary text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-muted',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="relative w-full sm:w-56">
              <IconSearch
                size={14}
                className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Tìm theo tên video..."
                aria-label="Tìm theo tên video"
                className="h-8 rounded-full pl-8 text-xs"
              />
            </div>
          </div>

          {visibleClips.length === 0 ? (
            <Empty>Không có video nào phù hợp với bộ lọc hiện tại.</Empty>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {visibleClips.map((clip) => {
                const thumbUrl = buildYouTubeThumbnailUrl(clip.source_url);
                const bars = computeVideoModeProgressBars(
                  clip.progress_by_mode,
                  clip.segments.length,
                  clip.questions.length,
                );
                return (
                  <article
                    key={clip.video_key}
                    data-testid={`video-drill-card-${clip.video_key}`}
                    className="group flex flex-col justify-between overflow-hidden rounded-xl border border-border/80 bg-card transition-colors hover:border-border"
                  >
                    <div className="flex flex-col">
                      <button
                        type="button"
                        onClick={() => openClip(clip, 'shadowing')}
                        aria-label={`Mở video ${clip.title}`}
                        data-testid={`video-thumbnail-${clip.video_key}`}
                        className="relative aspect-video w-full cursor-pointer overflow-hidden bg-muted text-left focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ring"
                      >
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={clip.title}
                            loading="lazy"
                            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex size-full items-center justify-center bg-gradient-to-br from-primary/15 via-muted to-muted/80">
                            <IconPlayerPlay
                              size={30}
                              className="text-primary/70"
                              aria-hidden="true"
                            />
                          </div>
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-transparent to-transparent opacity-80 transition-opacity group-hover:opacity-100" />
                        {clip.is_teacher_assigned && (
                          <span
                            className="pointer-events-none absolute top-2 left-2 rounded-md bg-amber-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950"
                            data-testid="video-teacher-assigned-badge"
                          >
                            Giáo viên giao
                          </span>
                        )}
                        <span className="pointer-events-none absolute right-2 bottom-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                          {formatSegmentTimestamp(clip.duration_seconds)}
                        </span>
                        <span
                          className="pointer-events-none absolute inset-0 flex items-center justify-center opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                          aria-hidden="true"
                        >
                          <span className="inline-flex size-9 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-md">
                            <IconPlayerPlay size={16} />
                          </span>
                        </span>
                      </button>

                      <div className="flex flex-col gap-2 p-2.5 pb-2">
                        <div className="flex flex-col gap-0.5">
                          <h3 className="m-0 line-clamp-2 text-[13px] font-semibold leading-snug text-foreground">
                            {clip.title}
                          </h3>
                          {clip.title_vi && (
                            <span className="line-clamp-1 text-[11px] text-muted-foreground">
                              {clip.title_vi}
                            </span>
                          )}
                          <div className="mt-0.5 flex items-center justify-between gap-1.5">
                            <span className="truncate text-[10px] font-medium text-muted-foreground/90">
                              {clip.topic ?? ''}
                            </span>
                            <div className="flex shrink-0 items-center gap-1">
                              <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                                {clip.cefr_level}
                              </Badge>
                              <Badge variant="secondary" className="px-1.5 py-0 text-[10px]">
                                {clip.speaker_accent}
                              </Badge>
                            </div>
                          </div>
                        </div>

                        {clip.teacher_note && (
                          <p className="m-0 line-clamp-1 text-[11px] text-muted-foreground">
                            GV: {clip.teacher_note}
                          </p>
                        )}

                        <div
                          className="grid grid-cols-2 gap-2 pt-0.5"
                          data-testid={`video-progress-bars-${clip.video_key}`}
                        >
                          {bars.map((bar) => (
                            <div key={bar.mode} className="flex flex-col gap-0.5">
                              <div className="flex items-center justify-between gap-1 text-xs">
                                <span className="truncate text-muted-foreground">{bar.label}</span>
                                <span className="shrink-0 font-semibold text-foreground tabular-nums">
                                  {bar.valueLabel}
                                </span>
                              </div>
                              <Progress value={bar.percent} className="h-1.5" />
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border/60 px-3 py-2.5">
                      <Button
                        type="button"
                        size="xs"
                        className="rounded-full px-3"
                        data-testid={`video-open-shadowing-${clip.video_key}`}
                        onClick={() => openClip(clip, 'shadowing')}
                      >
                        <IconMicrophone data-icon="inline-start" aria-hidden="true" />
                        <span>Shadowing</span>
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="rounded-full px-3"
                        data-testid={`video-open-dictation-${clip.video_key}`}
                        onClick={() => openClip(clip, 'dictation')}
                      >
                        <span>Chép chính tả</span>
                      </Button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
