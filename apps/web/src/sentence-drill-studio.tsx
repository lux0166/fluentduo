import { useEffect, useMemo, useRef, useState } from 'react';
import {
  IconArrowBackUp,
  IconArrowLeft,
  IconArrowRight,
  IconBook2,
  IconBookmarkPlus,
  IconCheck,
  IconHelpCircle,
  IconPlayerStop,
  IconRefresh,
  IconTrash,
  IconVolume,
} from '@tabler/icons-react';
import { request, useAction, useLoad } from './api';
import type { Input, Output } from './api';
import { GrammarGuideSheet } from './components/grammar-guide-sheet';
import { ClickableTextWithLookup } from './components/word-lookup-popover';
import { errorMessage } from './copy';
import { pickVoiceForAccent, type SpeechAccent } from './lib/bilingual-reading-utils';
import { findGrammarGuideForTag, type GrammarGuide } from './lib/grammar-guide-catalog';
import {
  buildShuffledOrderChips,
  evaluateDictation,
  evaluateTranslation,
  evaluateWordOrder,
  extractSentenceOrderTokens,
  type DictationEvaluation,
  type OrderChip,
  type TranslationEvaluation,
  type WordOrderEvaluation,
} from './lib/sentence-drill-utils';
import { Empty, LoadState, Notice } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';

export type SentenceDrillsResponse = Output<'/api/v1/ai-practice/sentence-drills'>;
export type SentenceDrillItem = SentenceDrillsResponse['items'][number];
export type SentenceDrillSourceKind = SentenceDrillItem['source_kind'];

export type SentenceDrillMode = 'dictation' | 'order' | 'translate';

type CreateReviewCardBody = Input<'/api/v1/ai-practice/review-cards', 'post'>;
type CreateReviewCardResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;

const SOURCE_BADGE_VARIANTS: Record<
  SentenceDrillSourceKind,
  'warning' | 'info' | 'success' | 'secondary'
> = {
  lesson_error: 'warning',
  review_card: 'info',
  goal: 'success',
  starter: 'secondary',
};

const DRILL_MODES: ReadonlyArray<{ id: SentenceDrillMode; label: string }> = [
  { id: 'dictation', label: 'Chép chính tả' },
  { id: 'order', label: 'Xếp câu' },
  { id: 'translate', label: 'Dịch câu' },
];

export interface SentenceDrillStudioProps {
  enrollmentId: string;
  canSaveVocab?: boolean;
  onCardSaved?: () => void;
}

export function SentenceDrillStudio({
  enrollmentId,
  canSaveVocab = false,
  onCardSaved,
}: SentenceDrillStudioProps) {
  const drillsLoad = useLoad(`sentence-drills:${enrollmentId}`, (signal) =>
    request<SentenceDrillsResponse>(
      `/ai-practice/sentence-drills?enrollment_id=${encodeURIComponent(enrollmentId)}&limit=6`,
      { signal },
    ),
  );

  const [mode, setMode] = useState<SentenceDrillMode>('dictation');
  const [currentIndex, setCurrentIndex] = useState(0);
  const [accent, setAccent] = useState<SpeechAccent>('en-US');
  const [speakingRate, setSpeakingRate] = useState<number | null>(null);
  const [showHint, setShowHint] = useState(false);

  // Mode-specific inputs & evaluations
  const [dictationInput, setDictationInput] = useState('');
  const [dictationResult, setDictationResult] = useState<DictationEvaluation | null>(null);

  const [selectedChipIds, setSelectedChipIds] = useState<string[]>([]);
  const [orderResult, setOrderResult] = useState<WordOrderEvaluation | null>(null);
  const [shuffleNonce, setShuffleNonce] = useState(0);

  const [translateInput, setTranslateInput] = useState('');
  const [translateResult, setTranslateResult] = useState<TranslationEvaluation | null>(null);

  // Session completion & saved cards tracking
  const [scoresByKey, setScoresByKey] = useState<Record<string, number>>({});
  const [savedSentenceIds, setSavedSentenceIds] = useState<Record<string, boolean>>({});
  const [localNotice, setLocalNotice] = useState('');
  const [activeGrammar, setActiveGrammar] = useState<{
    guide: GrammarGuide;
    sourceTag: string;
  } | null>(null);

  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const saveAction = useAction();

  const ttsSupported =
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function';

  const items = drillsLoad.result.state === 'ready' ? drillsLoad.result.data.items : [];
  const safeIndex = items.length > 0 ? Math.min(currentIndex, items.length - 1) : 0;
  const currentItem = items[safeIndex] ?? null;

  const expectedOrderTokens = useMemo(
    () => (currentItem ? extractSentenceOrderTokens(currentItem.english, currentItem.tokens) : []),
    [currentItem?.id, currentItem?.english, currentItem?.tokens],
  );

  const shuffledChips = useMemo<OrderChip[]>(
    () =>
      currentItem
        ? buildShuffledOrderChips(
            currentItem.english,
            currentItem.tokens,
            `${currentItem.id}:${shuffleNonce}`,
          )
        : [],
    [currentItem?.id, currentItem?.english, currentItem?.tokens, shuffleNonce],
  );

  const selectedChips = useMemo(
    () =>
      selectedChipIds
        .map((id) => shuffledChips.find((chip) => chip.id === id))
        .filter((chip): chip is OrderChip => Boolean(chip)),
    [selectedChipIds, shuffledChips],
  );

  function stopSpeech() {
    utteranceRef.current = null;
    setSpeakingRate(null);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancellation errors
      }
    }
  }

  function resetCurrentInputs() {
    stopSpeech();
    setShowHint(false);
    setDictationInput('');
    setDictationResult(null);
    setSelectedChipIds([]);
    setOrderResult(null);
    setTranslateInput('');
    setTranslateResult(null);
    setLocalNotice('');
    saveAction.clearError();
  }

  useEffect(() => {
    resetCurrentInputs();
  }, [currentItem?.id, mode]);

  useEffect(() => {
    setCurrentIndex(0);
    setScoresByKey({});
    setSavedSentenceIds({});
    resetCurrentInputs();
    return () => {
      stopSpeech();
    };
  }, [enrollmentId]);

  function speakSentence(rate: 0.8 | 1.0) {
    if (!ttsSupported || !currentItem) return;
    if (speakingRate === rate) {
      stopSpeech();
      return;
    }
    stopSpeech();
    try {
      const utterance = new window.SpeechSynthesisUtterance(currentItem.english);
      utterance.lang = accent;
      utterance.rate = rate;
      const voices =
        typeof window.speechSynthesis.getVoices === 'function'
          ? window.speechSynthesis.getVoices()
          : [];
      const voice = pickVoiceForAccent(voices, accent);
      if (voice) utterance.voice = voice;
      utterance.onend = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setSpeakingRate(null);
        }
      };
      utterance.onerror = () => {
        if (utteranceRef.current === utterance) {
          utteranceRef.current = null;
          setSpeakingRate(null);
        }
      };
      utteranceRef.current = utterance;
      setSpeakingRate(rate);
      window.speechSynthesis.speak(utterance);
    } catch {
      setSpeakingRate(null);
    }
  }

  function recordScore(itemId: string, accuracyPercent: number) {
    const key = `${mode}:${itemId}`;
    setScoresByKey((prev) => ({
      ...prev,
      [key]: Math.max(prev[key] ?? 0, accuracyPercent),
    }));
  }

  function handleCheckDictation(event: React.FormEvent) {
    event.preventDefault();
    if (!currentItem) return;
    const result = evaluateDictation(currentItem.english, dictationInput);
    setDictationResult(result);
    recordScore(currentItem.id, result.accuracyPercent);
  }

  function handleCheckOrder() {
    if (!currentItem || selectedChips.length === 0) return;
    const result = evaluateWordOrder(
      expectedOrderTokens,
      selectedChips.map((chip) => chip.text),
    );
    setOrderResult(result);
    if (result.isComplete) {
      recordScore(currentItem.id, result.accuracyPercent);
    }
  }

  function handleCheckTranslation(event: React.FormEvent) {
    event.preventDefault();
    if (!currentItem) return;
    const result = evaluateTranslation(currentItem.english, translateInput);
    setTranslateResult(result);
    recordScore(currentItem.id, result.accuracyPercent);
  }

  function handleSaveSentenceCard() {
    if (!currentItem || !canSaveVocab || saveAction.busy || savedSentenceIds[currentItem.id]) {
      return;
    }
    const focusLabel =
      findGrammarGuideForTag(currentItem.focus_tag)?.shortLabel ?? currentItem.focus_tag;
    const body: CreateReviewCardBody = {
      enrollment_id: enrollmentId,
      skill: 'speaking',
      category: 'grammar',
      prompt_front: currentItem.english.slice(0, 500),
      answer_back: `${currentItem.vietnamese} (${focusLabel} - ${currentItem.source_label})`.slice(
        0,
        1000,
      ),
      example_sentence: currentItem.english.slice(0, 500),
    };
    void saveAction.run(
      async () => {
        await saveAction.send<CreateReviewCardResponse>(
          '/ai-practice/review-cards',
          { method: 'POST', body },
          true,
        );
        setSavedSentenceIds((prev) => ({ ...prev, [currentItem.id]: true }));
        setLocalNotice('Đã lưu mẫu câu vào sổ tay ôn tập.');
        onCardSaved?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  if (drillsLoad.result.state !== 'ready') {
    return (
      <Card
        className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none"
        data-testid="sentence-drill-studio"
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

  if (items.length === 0 || !currentItem) {
    return (
      <Card
        className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none"
        data-testid="sentence-drill-studio"
      >
        <CardContent className="p-5 sm:p-6">
          <Empty>
            Chưa có câu luyện cho hồ sơ này. Hãy hoàn thành buổi học hoặc lưu từ để tạo bộ câu.
          </Empty>
        </CardContent>
      </Card>
    );
  }

  const matchedGuide = findGrammarGuideForTag(currentItem.focus_tag);
  const completedCountInMode = items.filter(
    (item) => scoresByKey[`${mode}:${item.id}`] !== undefined,
  ).length;
  const averageScoreInMode =
    completedCountInMode > 0
      ? Math.round(
          items.reduce((sum, item) => sum + (scoresByKey[`${mode}:${item.id}`] ?? 0), 0) /
            completedCountInMode,
        )
      : null;

  const hasCheckedCurrent =
    (mode === 'dictation' && dictationResult !== null) ||
    (mode === 'order' && orderResult !== null) ||
    (mode === 'translate' && translateResult !== null);

  return (
    <section
      className="flex min-w-0 flex-col gap-4"
      aria-label="Luyện câu 5 phút"
      data-testid="sentence-drill-studio"
    >
      {localNotice && <Notice>{localNotice}</Notice>}
      {saveAction.error && <Notice error>{saveAction.error}</Notice>}

      <Card className="rounded-3xl border-border/80 bg-[color:var(--learner-surface-card)] shadow-none">
        <CardContent className="flex min-w-0 flex-col gap-4 p-4 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="m-0 text-base font-semibold tracking-tight text-foreground">
                Luyện câu 5 phút
              </h2>
              <Badge variant="outline" className="tabular-nums">
                Câu {safeIndex + 1}/{items.length}
              </Badge>
              {completedCountInMode > 0 && averageScoreInMode !== null && (
                <Badge variant="success" className="tabular-nums">
                  {completedCountInMode}/{items.length} câu ({averageScoreInMode}%)
                </Badge>
              )}
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => {
                setCurrentIndex(0);
                setShuffleNonce((n) => n + 1);
                drillsLoad.reload();
              }}
            >
              <IconRefresh data-icon="inline-start" aria-hidden="true" />
              <span>Làm mới bộ câu</span>
            </Button>
          </div>

          <div
            className="grid w-full grid-cols-3 gap-1 rounded-2xl border border-border/75 bg-muted/80 p-1 sm:inline-flex sm:w-fit"
            role="group"
            aria-label="Chọn chế độ luyện câu"
            data-testid="sentence-drill-mode-bar"
          >
            {DRILL_MODES.map((entry) => {
              const active = mode === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`drill-mode-${entry.id}`}
                  onClick={() => setMode(entry.id)}
                  className={cn(
                    'inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center rounded-xl border px-2.5 text-center text-xs font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring sm:px-4',
                    active
                      ? 'border-border/80 bg-card text-foreground shadow-2xs'
                      : 'border-transparent bg-transparent text-muted-foreground hover:text-foreground',
                  )}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-y border-border/70 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={SOURCE_BADGE_VARIANTS[currentItem.source_kind]}
                data-testid="drill-source-badge"
              >
                {currentItem.source_label}
              </Badge>

              {matchedGuide ? (
                <button
                  type="button"
                  data-testid="drill-focus-grammar-btn"
                  aria-label={`Mở thẻ ngữ pháp: ${matchedGuide.shortLabel}`}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs font-semibold text-foreground transition-colors duration-150 hover:bg-accent focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() =>
                    setActiveGrammar({
                      guide: matchedGuide,
                      sourceTag: matchedGuide.shortLabel,
                    })
                  }
                >
                  <IconBook2 size={14} aria-hidden="true" />
                  <span>{matchedGuide.shortLabel}</span>
                </button>
              ) : (
                <Badge variant="outline">{currentItem.focus_tag}</Badge>
              )}
            </div>

            {currentItem.hint && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                aria-expanded={showHint}
                onClick={() => setShowHint((prev) => !prev)}
              >
                <IconHelpCircle data-icon="inline-start" aria-hidden="true" />
                <span>{showHint ? 'Ẩn gợi ý' : 'Gợi ý'}</span>
              </Button>
            )}
          </div>

          {showHint && currentItem.hint && (
            <div className="rounded-xl border border-border bg-muted/35 px-3.5 py-2.5 text-xs leading-relaxed text-foreground">
              <strong className="font-semibold">Gợi ý: </strong>
              <span>{currentItem.hint}</span>
            </div>
          )}

          {ttsSupported && (mode !== 'translate' || hasCheckedCurrent) && (
            <div
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/75 bg-muted/25 p-3"
              aria-label="Điều khiển âm thanh câu mẫu"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant={speakingRate === 1.0 ? 'default' : 'outline'}
                  size="sm"
                  className="rounded-full"
                  aria-pressed={speakingRate === 1.0}
                  data-testid="drill-play-audio"
                  onClick={() => speakSentence(1.0)}
                >
                  {speakingRate === 1.0 ? (
                    <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                  ) : (
                    <IconVolume data-icon="inline-start" aria-hidden="true" />
                  )}
                  <span>{speakingRate === 1.0 ? 'Đang phát' : 'Nghe câu'}</span>
                </Button>
                <Button
                  type="button"
                  variant={speakingRate === 0.8 ? 'default' : 'outline'}
                  size="sm"
                  className="rounded-full"
                  aria-pressed={speakingRate === 0.8}
                  data-testid="drill-play-slow"
                  onClick={() => speakSentence(0.8)}
                >
                  {speakingRate === 0.8 ? (
                    <IconPlayerStop data-icon="inline-start" aria-hidden="true" />
                  ) : (
                    <IconVolume data-icon="inline-start" aria-hidden="true" />
                  )}
                  <span>Chậm 0.8x</span>
                </Button>
              </div>

              <div className="fleet-segmented" role="group" aria-label="Chọn giọng đọc">
                <button
                  type="button"
                  aria-pressed={accent === 'en-US'}
                  data-testid="drill-accent-us"
                  className="fleet-segmented-btn min-h-11 min-w-11 px-2.5 text-xs font-semibold"
                  onClick={() => {
                    stopSpeech();
                    setAccent('en-US');
                  }}
                >
                  US
                </button>
                <button
                  type="button"
                  aria-pressed={accent === 'en-GB'}
                  data-testid="drill-accent-uk"
                  className="fleet-segmented-btn min-h-11 min-w-11 px-2.5 text-xs font-semibold"
                  onClick={() => {
                    stopSpeech();
                    setAccent('en-GB');
                  }}
                >
                  UK
                </button>
              </div>
            </div>
          )}

          {mode === 'dictation' && (
            <form className="flex flex-col gap-3" onSubmit={handleCheckDictation}>
              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`drill-dictation-${currentItem.id}`}
                  className="text-sm font-semibold text-foreground"
                >
                  Gõ lại câu bạn nghe được
                </label>
                <Textarea
                  id={`drill-dictation-${currentItem.id}`}
                  rows={3}
                  maxLength={400}
                  value={dictationInput}
                  onChange={(event) => setDictationInput(event.target.value)}
                  placeholder="Type the English sentence here..."
                  data-testid="drill-dictation-input"
                  className="min-h-24 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  className="rounded-full"
                  disabled={!dictationInput.trim()}
                  data-testid="drill-check-btn"
                >
                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                  <span>Kiểm tra</span>
                </Button>
                {dictationResult && (
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => {
                      setDictationInput('');
                      setDictationResult(null);
                    }}
                  >
                    Gõ lại
                  </Button>
                )}
              </div>

              {dictationResult && (
                <div
                  className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-4"
                  data-testid="drill-feedback"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge
                      variant={
                        dictationResult.isExact
                          ? 'success'
                          : dictationResult.accuracyPercent >= 75
                            ? 'warning'
                            : 'destructive'
                      }
                      className="tabular-nums"
                    >
                      {dictationResult.isExact
                        ? 'Chính xác 100%'
                        : `Khớp ${dictationResult.accuracyPercent}% (${dictationResult.matchedCount}/${dictationResult.expectedCount} từ)`}
                    </Badge>
                  </div>

                  <div className="flex flex-wrap gap-1.5" aria-label="Đối chiếu từng từ">
                    {dictationResult.tokens.map((tok, idx) => {
                      if (tok.status === 'correct') {
                        return (
                          <span
                            key={`d-${idx}`}
                            className="rounded-lg border border-status-success-border bg-status-success-bg px-2 py-1 text-xs font-medium text-status-success-fg"
                          >
                            {tok.expected}
                          </span>
                        );
                      }
                      if (tok.status === 'missing') {
                        return (
                          <span
                            key={`d-${idx}`}
                            className="rounded-lg border border-dashed border-status-warning-border bg-status-warning-bg px-2 py-1 text-xs font-medium text-status-warning-fg"
                          >
                            +{tok.expected}
                          </span>
                        );
                      }
                      if (tok.status === 'substituted') {
                        return (
                          <span
                            key={`d-${idx}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-status-danger-border bg-status-danger-bg px-2 py-1 text-xs font-medium text-status-danger-fg"
                          >
                            <span className="line-through">{tok.actual}</span>
                            <span aria-hidden="true">-&gt;</span>
                            <span className="font-semibold text-foreground">{tok.expected}</span>
                          </span>
                        );
                      }
                      return (
                        <span
                          key={`d-${idx}`}
                          className="rounded-lg border border-status-danger-border bg-status-danger-bg px-2 py-1 text-xs font-medium text-status-danger-fg line-through"
                        >
                          {tok.actual}
                        </span>
                      );
                    })}
                  </div>

                  <div className="flex flex-col gap-1 border-t border-border/70 pt-2.5 text-sm">
                    <p className="m-0 font-medium text-foreground">
                      <ClickableTextWithLookup
                        text={currentItem.english}
                        enrollmentId={canSaveVocab ? enrollmentId : null}
                        skill="listening"
                        sourceLabel={currentItem.source_label}
                        onWordSaved={() => {
                          setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                          onCardSaved?.();
                        }}
                      />
                    </p>
                    <p className="m-0 text-xs text-muted-foreground">{currentItem.vietnamese}</p>
                  </div>
                </div>
              )}
            </form>
          )}

          {mode === 'order' && (
            <div className="flex flex-col gap-3">
              <div className="rounded-2xl border border-border/75 bg-muted/25 px-3.5 py-2.5">
                <span className="block text-xs font-semibold text-muted-foreground">Nghĩa câu</span>
                <p className="mt-0.5 mb-0 text-sm font-medium text-foreground">
                  {currentItem.vietnamese}
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    Câu bạn đang xếp ({selectedChips.length}/{expectedOrderTokens.length})
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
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
                      variant="outline"
                      size="sm"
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
                  className="flex min-h-16 flex-wrap items-center gap-2 rounded-2xl border border-dashed border-border bg-card p-3"
                  data-testid="drill-order-tray"
                  aria-label="Các từ đã chọn"
                >
                  {selectedChips.length === 0 ? (
                    <span className="text-xs text-muted-foreground">
                      Chạm từng từ bên dưới theo đúng thứ tự câu.
                    </span>
                  ) : (
                    selectedChips.map((chip, idx) => {
                      const slot = orderResult?.slotResults[idx];
                      return (
                        <button
                          key={chip.id}
                          type="button"
                          aria-label={`Bỏ từ ${chip.text} khỏi vị trí ${idx + 1}`}
                          onClick={() => {
                            setSelectedChipIds((prev) => prev.filter((id) => id !== chip.id));
                            setOrderResult(null);
                          }}
                          className={cn(
                            'inline-flex min-h-11 cursor-pointer items-center rounded-xl border px-3 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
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

              <div
                className="flex flex-wrap gap-2"
                role="group"
                aria-label="Kho từ để xếp câu"
                data-testid="drill-order-bank"
              >
                {shuffledChips.map((chip) => {
                  const used = selectedChipIds.includes(chip.id);
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      disabled={used}
                      data-testid="drill-order-chip"
                      aria-label={`Chọn từ ${chip.text}`}
                      onClick={() => {
                        if (used) return;
                        setSelectedChipIds((prev) => [...prev, chip.id]);
                        setOrderResult(null);
                      }}
                      className={cn(
                        'inline-flex min-h-11 cursor-pointer items-center rounded-xl border px-3.5 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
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

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  className="rounded-full"
                  disabled={selectedChips.length !== expectedOrderTokens.length}
                  data-testid="drill-check-btn"
                  onClick={handleCheckOrder}
                >
                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                  <span>Kiểm tra</span>
                </Button>
              </div>

              {orderResult && (
                <div
                  className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-4"
                  data-testid="drill-feedback"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={orderResult.isCorrect ? 'success' : 'warning'}
                      className="tabular-nums"
                    >
                      {orderResult.isCorrect
                        ? 'Xếp câu chính xác 100%'
                        : `Đúng ${orderResult.accuracyPercent}% vị trí`}
                    </Badge>
                  </div>
                  <p className="m-0 text-sm font-medium text-foreground">
                    <ClickableTextWithLookup
                      text={currentItem.english}
                      enrollmentId={canSaveVocab ? enrollmentId : null}
                      skill="speaking"
                      sourceLabel={currentItem.source_label}
                      onWordSaved={() => {
                        setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                        onCardSaved?.();
                      }}
                    />
                  </p>
                </div>
              )}
            </div>
          )}

          {mode === 'translate' && (
            <form className="flex flex-col gap-3" onSubmit={handleCheckTranslation}>
              <div
                className="rounded-2xl border border-border/75 bg-muted/25 px-4 py-3"
                data-testid="drill-vietnamese-prompt"
              >
                <span className="block text-xs font-semibold text-muted-foreground">
                  Câu tiếng Việt
                </span>
                <p className="mt-1 mb-0 text-base font-medium text-foreground">
                  {currentItem.vietnamese}
                </p>
              </div>

              <div className="flex flex-col gap-1.5">
                <label
                  htmlFor={`drill-translate-${currentItem.id}`}
                  className="text-sm font-semibold text-foreground"
                >
                  Dịch sang tiếng Anh
                </label>
                <Textarea
                  id={`drill-translate-${currentItem.id}`}
                  rows={3}
                  maxLength={400}
                  value={translateInput}
                  onChange={(event) => setTranslateInput(event.target.value)}
                  placeholder="Write your English translation..."
                  data-testid="drill-translate-input"
                  className="min-h-24 text-sm"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="submit"
                  className="rounded-full"
                  disabled={!translateInput.trim()}
                  data-testid="drill-check-btn"
                >
                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                  <span>Kiểm tra bản dịch</span>
                </Button>
                {translateResult && (
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={() => {
                      setTranslateInput('');
                      setTranslateResult(null);
                    }}
                  >
                    Dịch lại
                  </Button>
                )}
              </div>

              {translateResult && (
                <div
                  className="flex flex-col gap-2.5 rounded-2xl border border-border bg-card p-4"
                  data-testid="drill-feedback"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      variant={
                        translateResult.status === 'exact'
                          ? 'success'
                          : translateResult.status === 'close'
                            ? 'warning'
                            : 'destructive'
                      }
                      className="tabular-nums"
                    >
                      {translateResult.status === 'exact'
                        ? 'Chính xác 100%'
                        : translateResult.status === 'close'
                          ? `Gần đúng (${translateResult.accuracyPercent}%)`
                          : `Đạt ${translateResult.accuracyPercent}%`}
                    </Badge>
                  </div>
                  <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                    {translateResult.feedbackVi}
                  </p>
                  <div className="border-t border-border/70 pt-2">
                    <span className="block text-xs font-semibold text-muted-foreground">
                      Câu mẫu chuẩn
                    </span>
                    <p className="mt-1 mb-0 text-sm font-medium text-foreground">
                      <ClickableTextWithLookup
                        text={currentItem.english}
                        enrollmentId={canSaveVocab ? enrollmentId : null}
                        skill="writing"
                        sourceLabel={currentItem.source_label}
                        onWordSaved={() => {
                          setLocalNotice('Đã lưu từ vào sổ tay kèm câu ngữ cảnh.');
                          onCardSaved?.();
                        }}
                      />
                    </p>
                  </div>
                </div>
              )}
            </form>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                disabled={safeIndex === 0}
                onClick={() => setCurrentIndex((idx) => Math.max(0, idx - 1))}
              >
                <IconArrowLeft data-icon="inline-start" aria-hidden="true" />
                <span>Câu trước</span>
              </Button>
              <Button
                type="button"
                variant={hasCheckedCurrent ? 'default' : 'outline'}
                size="sm"
                className="rounded-full"
                disabled={safeIndex >= items.length - 1}
                data-testid="drill-next-btn"
                onClick={() => setCurrentIndex((idx) => Math.min(items.length - 1, idx + 1))}
              >
                <span>Câu tiếp</span>
                <IconArrowRight data-icon="inline-end" aria-hidden="true" />
              </Button>
            </div>

            {canSaveVocab && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="rounded-full"
                disabled={saveAction.busy || Boolean(savedSentenceIds[currentItem.id])}
                data-testid="drill-save-card-btn"
                onClick={handleSaveSentenceCard}
              >
                {savedSentenceIds[currentItem.id] ? (
                  <IconCheck data-icon="inline-start" aria-hidden="true" />
                ) : (
                  <IconBookmarkPlus data-icon="inline-start" aria-hidden="true" />
                )}
                <span>
                  {saveAction.busy
                    ? 'Đang lưu…'
                    : savedSentenceIds[currentItem.id]
                      ? 'Đã lưu vào sổ tay'
                      : 'Lưu câu vào sổ tay'}
                </span>
              </Button>
            )}
          </div>

          {completedCountInMode === items.length &&
            items.length > 0 &&
            averageScoreInMode !== null && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-status-success-border bg-status-success-bg px-4 py-3 text-xs text-status-success-fg"
                role="status"
                data-testid="drill-session-complete"
              >
                <span className="font-semibold">
                  Đã hoàn thành {items.length}/{items.length} câu ({averageScoreInMode}%).
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="rounded-full"
                  onClick={() => {
                    setCurrentIndex(0);
                    setShuffleNonce((n) => n + 1);
                    resetCurrentInputs();
                  }}
                >
                  <IconRefresh data-icon="inline-start" aria-hidden="true" />
                  <span>Luyện lại từ đầu</span>
                </Button>
              </div>
            )}
        </CardContent>
      </Card>

      <GrammarGuideSheet
        guide={activeGrammar?.guide ?? null}
        sourceTag={activeGrammar?.sourceTag ?? null}
        open={Boolean(activeGrammar)}
        onClose={() => setActiveGrammar(null)}
        enrollmentId={canSaveVocab ? enrollmentId : null}
        workspaceShell="learner"
        onSaved={() => {
          setLocalNotice('Đã lưu thẻ ngữ pháp vào sổ tay.');
          onCardSaved?.();
        }}
      />
    </section>
  );
}
