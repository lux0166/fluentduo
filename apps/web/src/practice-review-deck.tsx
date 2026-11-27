import { useEffect, useEffectEvent, useState } from 'react';
import {
  IconCards,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconList,
  IconRefresh,
  IconSparkles,
  IconVolume,
} from '@tabler/icons-react';
import { listPath, request, useAction, useLoad } from './api';
import type { Output } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { usePageCursor } from './cursor-history';
import { errorMessage } from './copy';
import { fullDay } from './dates';
import {
  buildClozePrompt,
  buildMcqChoices,
  checkClozeAnswer,
  formatFsrsIntervalLabel,
  fsrsStateLabel,
  normalizeReviewCard,
} from './learner-fsrs-utils';
import type { FsrsRating, StudyMode } from './learner-fsrs-utils';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import { cn } from './lib/utils';
import { Empty, LoadState, Notice, PageControls } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

type ReviewCardListResponse = Output<'/api/v1/ai-practice/review-cards'>;
type ReviewCard = ReviewCardListResponse['items'][number];
type ReviewCardDecisionResponse = Output<
  '/api/v1/ai-practice/review-cards/{id}/reviews',
  'post',
  200
>;

const SOURCE_LABELS: Record<ReviewCard['source_type'], string> = {
  lesson_error: 'Lỗi buổi học',
  lesson_takeaway: 'Cụm từ buổi học',
  ai_practice_error: 'Lỗi tự luyện AI',
};

const CATEGORY_LABELS: Record<ReviewCard['category'], string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc',
};

const RATING_CONFIG: ReadonlyArray<{
  rating: FsrsRating;
  shortcut: string;
  label: string;
  fallbackDays: number;
}> = [
  { rating: 'again', shortcut: '1', label: 'Lại', fallbackDays: 0 },
  { rating: 'hard', shortcut: '2', label: 'Khó', fallbackDays: 1 },
  { rating: 'good', shortcut: '3', label: 'Tốt', fallbackDays: 2 },
  { rating: 'easy', shortcut: '4', label: 'Dễ', fallbackDays: 7 },
];

function formatNumberVi(value: number): string {
  return new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 1 }).format(value);
}

function speakEnglishSample(text: string) {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US';
    utterance.rate = 0.95;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore browser speech synthesis failures quietly.
  }
}

function CardStatusBadge({ card }: { card: ReviewCard }) {
  const state = card.fsrs_state;
  const stability = card.fsrs_stability;
  const retrievability = card.fsrs_retrievability;

  const metricLabel =
    typeof stability === 'number' && typeof retrievability === 'number' && stability > 0
      ? `${fsrsStateLabel(state)} · S ${formatNumberVi(Math.round(stability * 10) / 10)}ng · R ${Math.round(retrievability * 100)}%`
      : state
        ? `${fsrsStateLabel(state)} · Mức ${card.leitner_box}/5`
        : `Mức ${card.leitner_box}/5`;

  return (
    <Badge
      variant={card.status === 'mastered' ? 'success' : card.is_due ? 'warning' : 'secondary'}
      className="tabular-nums"
    >
      {metricLabel} ·{' '}
      {card.status === 'mastered'
        ? 'Thành thạo'
        : card.is_due
          ? 'Đến hạn'
          : `Hẹn ${fullDay(card.due_at)}`}
    </Badge>
  );
}

function FsrsRatingButtons({
  card,
  busy,
  recommended,
  onRate,
}: {
  card: ReviewCard;
  busy: boolean;
  recommended?: FsrsRating | undefined;
  onRate: (card: ReviewCard, rating: FsrsRating) => void;
}) {
  return (
    <div
      className="grid grid-cols-2 gap-2 sm:grid-cols-4"
      role="group"
      aria-label="Đánh giá mức độ ghi nhớ thẻ"
    >
      {RATING_CONFIG.map((item) => {
        const preview = card.interval_previews?.[item.rating];
        const intervalText = formatFsrsIntervalLabel(preview, item.fallbackDays);
        const isRecommended = recommended ? recommended === item.rating : item.rating === 'good';
        return (
          <Button
            key={item.rating}
            type="button"
            variant={isRecommended ? 'default' : 'outline'}
            disabled={busy}
            onClick={() => onRate(card, item.rating)}
            className="flex h-auto min-h-11 flex-col items-center justify-center gap-0.5 px-2.5 py-2"
          >
            <span className="text-xs font-semibold">
              {item.shortcut} · {item.label}
            </span>
            <span
              className={cn(
                'text-[11px] font-medium tabular-nums',
                isRecommended ? 'text-primary-foreground/85' : 'text-muted-foreground',
              )}
            >
              {intervalText}
            </span>
          </Button>
        );
      })}
    </div>
  );
}

export function PracticeReviewDeck({
  enrollmentId,
  initialSkill = '',
  onReviewed,
}: {
  enrollmentId: string;
  initialSkill?: Skill | '';
  onReviewed?: () => void;
}) {
  const [dueOnly, setDueOnly] = useState(false);
  const [skill, setSkill] = useState<Skill | ''>(initialSkill);
  const [status, setStatus] = useState<ReviewCard['status'] | ''>('');

  useEffect(() => {
    if (initialSkill) {
      setSkill(initialSkill);
      setFocusIndex(0);
    }
  }, [initialSkill]);
  const [viewMode, setViewMode] = useState<'focus' | 'list'>('focus');
  const [studyMode, setStudyMode] = useState<StudyMode>('flashcard');
  const [focusIndex, setFocusIndex] = useState(0);
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [selectedMcq, setSelectedMcq] = useState<Record<string, string>>({});
  const [clozeInputs, setClozeInputs] = useState<Record<string, string>>({});
  const [clozeChecked, setClozeChecked] = useState<Record<string, boolean>>({});
  const [lastFeedback, setLastFeedback] = useState('');

  const pages = usePageCursor();
  const reviewAction = useAction();

  const path = listPath('/ai-practice/review-cards', {
    enrollment_id: enrollmentId,
    limit: '20',
    due_only: dueOnly ? 'true' : undefined,
    skill: skill || undefined,
    status: status || undefined,
    sort: 'due_asc',
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) =>
    request<ReviewCardListResponse>(path, { signal }),
  );
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;
  const items = result.state === 'ready' ? result.data.items : [];
  const safeIndex = items.length > 0 ? Math.min(focusIndex, items.length - 1) : 0;
  const activeCard = items[safeIndex];
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  function toggleReveal(cardId: string) {
    setRevealedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  }

  function submitReview(card: ReviewCard, rating: FsrsRating) {
    setLastFeedback('');
    void reviewAction.run(
      async () => {
        const res = await reviewAction.send<ReviewCardDecisionResponse>(
          `/ai-practice/review-cards/${encodeURIComponent(card.id)}/reviews`,
          {
            method: 'POST',
            body: { rating },
          },
          true,
        );
        const intervalLabel = formatFsrsIntervalLabel(
          res.interval_minutes
            ? {
                interval_days: res.interval_days,
                interval_minutes: res.interval_minutes,
              }
            : undefined,
          res.interval_days,
        );
        setLastFeedback(
          res.card.status === 'mastered'
            ? `Đã đạt mức Thành thạo (Độ bền ${formatNumberVi(res.fsrs_stability ?? 30)} ngày, hẹn sau ${intervalLabel}).`
            : `Đã cập nhật FSRS (Mức ${res.previous_box} → ${res.next_box}) · Hẹn ôn lại sau ${intervalLabel}.`,
        );
        setRevealedIds((prev) => {
          const copy = { ...prev };
          delete copy[card.id];
          return copy;
        });
        setSelectedMcq((prev) => {
          const copy = { ...prev };
          delete copy[card.id];
          return copy;
        });
        setClozeChecked((prev) => {
          const copy = { ...prev };
          delete copy[card.id];
          return copy;
        });
        reload();
        onReviewed?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  const activeCardReadyToRate = (() => {
    if (!activeCard || viewMode !== 'focus' || activeCard.status === 'archived') return false;
    if (studyMode === 'flashcard') return Boolean(revealedIds[activeCard.id]);
    if (studyMode === 'mcq') return Boolean(selectedMcq[activeCard.id]);
    return Boolean(clozeChecked[activeCard.id]);
  })();

  const handleShortcutRate = useEffectEvent((card: ReviewCard, rating: FsrsRating) => {
    submitReview(card, rating);
  });

  useEffect(() => {
    if (viewMode !== 'focus' || !activeCard) return;

    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (event.code === 'Space' && studyMode === 'flashcard' && activeCard) {
        event.preventDefault();
        setRevealedIds((prev) => ({ ...prev, [activeCard.id]: !prev[activeCard.id] }));
        return;
      }

      if (!activeCardReadyToRate || reviewAction.busy || !activeCard) return;
      const shortcutMatch = RATING_CONFIG.find((cfg) => cfg.shortcut === event.key);
      if (shortcutMatch) {
        event.preventDefault();
        handleShortcutRate(activeCard, shortcutMatch.rating);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [viewMode, activeCard, studyMode, activeCardReadyToRate, reviewAction.busy]);

  const summary = result.state === 'ready' ? result.data.summary : undefined;
  const fsrsLearningCount = summary
    ? (summary.fsrs_counts?.new_count ?? 0) +
      (summary.fsrs_counts?.learning_count ?? 0) +
      (summary.fsrs_counts?.relearning_count ?? summary.box_counts.box_1)
    : 0;
  const fsrsReviewCount = summary
    ? (summary.fsrs_counts?.review_count ??
      summary.box_counts.box_2 + summary.box_counts.box_3 + summary.box_counts.box_4)
    : 0;

  return (
    <Card
      className="practice-jump-target overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs"
      id="practice-review-deck"
      role="region"
      tabIndex={-1}
      aria-label="Bộ thẻ ôn tập FSRS"
      data-testid="practice-review-deck"
    >
      <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Thẻ ôn tập FSRS
            </h2>
            <InfoTip label="Giải thích thuật toán FSRS">
              FSRS tính độ khó (D), độ bền trí nhớ (S) và xác suất nhớ lại (R) của từng thẻ để xếp
              thẻ sắp quên lên trước và giảm lượt ôn dư thừa.
            </InfoTip>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              type="single"
              value={viewMode}
              onValueChange={(next) => {
                if (next === 'focus' || next === 'list') setViewMode(next);
              }}
              aria-label="Chế độ hiển thị bộ thẻ"
            >
              <ToggleGroupItem value="focus" className="gap-1.5 px-3 text-xs">
                <IconSparkles size={14} stroke={1.75} aria-hidden="true" />
                <span>Học tập trung</span>
              </ToggleGroupItem>
              <ToggleGroupItem value="list" className="gap-1.5 px-3 text-xs">
                <IconList size={14} stroke={1.75} aria-hidden="true" />
                <span>Danh sách</span>
              </ToggleGroupItem>
            </ToggleGroup>

            <Button
              type="button"
              variant={dueOnly ? 'default' : 'outline'}
              onClick={() => {
                setDueOnly((prev) => !prev);
                setFocusIndex(0);
                pages.reset();
              }}
            >
              <span>{dueOnly ? 'Hiện tất cả thẻ' : 'Chỉ thẻ đến hạn'}</span>
            </Button>

            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Đồng bộ thẻ"
              title="Đồng bộ thẻ"
              onClick={reload}
            >
              <IconRefresh aria-hidden="true" />
            </Button>
          </div>
        </div>

        {result.state !== 'ready' || !summary ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 border-b border-border/70 pb-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div
                className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground tabular-nums"
                data-testid="fsrs-summary"
                role="group"
                aria-label="Tóm tắt bộ thẻ FSRS"
              >
                <span>
                  <strong className="font-semibold text-primary">{summary.due_count}</strong> đến
                  hạn
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-foreground">{fsrsLearningCount}</strong>{' '}
                  đang học
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-foreground">{fsrsReviewCount}</strong> củng
                  cố
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="font-semibold text-status-success-fg">
                    {summary.mastered_count}
                  </strong>{' '}
                  thành thạo
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:w-auto sm:min-w-[290px]">
                <div>
                  <label htmlFor="deck-skill" className="sr-only">
                    Kỹ năng của thẻ
                  </label>
                  <NativeSelect
                    id="deck-skill"
                    value={skill}
                    onChange={(event) => {
                      setSkill(event.target.value as Skill | '');
                      setFocusIndex(0);
                      pages.reset();
                    }}
                  >
                    <option value="">Tất cả kỹ năng</option>
                    {assessmentSkills.map((value) => (
                      <option key={value} value={value}>
                        {skillNames[value]}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
                <div>
                  <label htmlFor="deck-status" className="sr-only">
                    Trạng thái thẻ
                  </label>
                  <NativeSelect
                    id="deck-status"
                    value={status}
                    onChange={(event) => {
                      setStatus(event.target.value as ReviewCard['status'] | '');
                      setFocusIndex(0);
                      pages.reset();
                    }}
                  >
                    <option value="">Tất cả trạng thái</option>
                    <option value="active">Đang ôn tập</option>
                    <option value="mastered">Thành thạo</option>
                    <option value="archived">Đã lưu trữ</option>
                  </NativeSelect>
                </div>
              </div>
            </div>

            {lastFeedback && <Notice>{lastFeedback}</Notice>}
            {reviewAction.error && <Notice error>{reviewAction.error}</Notice>}

            {items.length === 0 ? (
              <Empty>
                {pages.cursor
                  ? 'Không còn thẻ ở trang này. Quay lại trang trước để xem các thẻ khác.'
                  : skill || status
                    ? 'Không có thẻ khớp với bộ lọc.'
                    : dueOnly
                      ? 'Chưa có thẻ đến hạn hôm nay.'
                      : 'Chưa có thẻ ôn tập. Thẻ được tạo từ lỗi trong buổi học, từ vựng cần nhớ và bài tự luyện.'}
              </Empty>
            ) : viewMode === 'focus' && activeCard ? (
              (() => {
                const normalized = normalizeReviewCard(activeCard);
                const skillTheme = LEARNER_SKILL_META[activeCard.skill];
                const isRevealed = Boolean(revealedIds[activeCard.id]);
                const mcqChoices = studyMode === 'mcq' ? buildMcqChoices(activeCard, items) : null;
                const chosenMcqId = selectedMcq[activeCard.id];
                const chosenMcqObj = mcqChoices?.find((c) => c.id === chosenMcqId);
                const clozePrompt = studyMode === 'cloze' ? buildClozePrompt(activeCard) : null;
                const clozeValue = clozeInputs[activeCard.id] ?? '';
                const isClozeSubmitted = Boolean(clozeChecked[activeCard.id]);
                const isClozeCorrect =
                  isClozeSubmitted && clozePrompt
                    ? checkClozeAnswer(clozeValue, clozePrompt.answer)
                    : false;

                const recommendedRating: FsrsRating | undefined =
                  studyMode === 'mcq' && chosenMcqObj
                    ? chosenMcqObj.isCorrect
                      ? 'good'
                      : 'again'
                    : studyMode === 'cloze' && isClozeSubmitted
                      ? isClozeCorrect
                        ? 'good'
                        : 'again'
                      : undefined;

                return (
                  <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <ToggleGroup
                        type="single"
                        value={studyMode}
                        onValueChange={(next) => {
                          if (next === 'flashcard' || next === 'mcq' || next === 'cloze') {
                            setStudyMode(next);
                          }
                        }}
                        aria-label="Chế độ ôn tập thẻ"
                      >
                        <ToggleGroupItem value="flashcard" className="px-3 text-xs">
                          Lật thẻ
                        </ToggleGroupItem>
                        <ToggleGroupItem value="mcq" className="px-3 text-xs">
                          Trắc nghiệm
                        </ToggleGroupItem>
                        <ToggleGroupItem value="cloze" className="px-3 text-xs">
                          Điền khuyết
                        </ToggleGroupItem>
                      </ToggleGroup>

                      <div className="flex items-center gap-2.5">
                        <span className="text-xs font-semibold text-muted-foreground tabular-nums">
                          Thẻ {safeIndex + 1}/{items.length}
                        </span>
                        <Progress
                          value={Math.round(((safeIndex + 1) / items.length) * 100)}
                          className="h-2 w-24 sm:w-28"
                          aria-label="Tiến độ phiên ôn thẻ"
                        />
                        {items.length > 1 && (
                          <div className="flex items-center gap-1">
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              aria-label="Thẻ trước"
                              disabled={safeIndex <= 0}
                              onClick={() => setFocusIndex((i) => Math.max(0, i - 1))}
                            >
                              <IconChevronLeft aria-hidden="true" />
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon"
                              aria-label="Thẻ sau"
                              disabled={safeIndex >= items.length - 1}
                              onClick={() =>
                                setFocusIndex((i) => Math.min(items.length - 1, i + 1))
                              }
                            >
                              <IconChevronRight aria-hidden="true" />
                            </Button>
                          </div>
                        )}
                      </div>
                    </div>

                    <article
                      className="flex flex-col gap-4 rounded-2xl border border-border/80 bg-card p-5 shadow-2xs sm:p-6"
                      data-testid="fsrs-focus-card"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={skillTheme.chipClass}
                            icon={renderSkillIcon(activeCard.skill, 13)}
                          >
                            <span>{skillNames[activeCard.skill]}</span>
                          </Badge>
                          <Badge variant="outline">{CATEGORY_LABELS[activeCard.category]}</Badge>
                          <Badge variant="secondary">{SOURCE_LABELS[activeCard.source_type]}</Badge>
                          <CardStatusBadge card={activeCard} />
                        </div>

                        {ttsSupported && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => speakEnglishSample(normalized.ttsText)}
                          >
                            <IconVolume data-icon="inline-start" aria-hidden="true" />
                            <span>Nghe mẫu</span>
                          </Button>
                        )}
                      </div>

                      {studyMode === 'flashcard' && (
                        <div className="flex flex-col gap-4">
                          <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-medium text-muted-foreground">
                              Mặt trước (Gợi nhớ chủ động)
                            </span>
                            <p className="text-base font-semibold leading-relaxed text-foreground">
                              {normalized.promptFront}
                            </p>
                          </div>

                          {!isRevealed ? (
                            <div className="flex flex-wrap items-center gap-3">
                              <Button
                                type="button"
                                variant="outline"
                                onClick={() => toggleReveal(activeCard.id)}
                              >
                                <IconCards data-icon="inline-start" aria-hidden="true" />
                                <span>Lật xem đáp án</span>
                              </Button>
                              <span className="text-xs text-muted-foreground">
                                Phím tắt: Space để lật · 1–4 để đánh giá
                              </span>
                            </div>
                          ) : (
                            <div
                              className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-muted/35 p-4"
                              data-testid="fsrs-card-back"
                            >
                              <span className="text-xs font-medium text-muted-foreground">
                                Đáp án chuẩn
                              </span>
                              <p className="text-base font-semibold text-primary">
                                {normalized.targetAnswer}
                              </p>
                              {normalized.explanation !== normalized.targetAnswer && (
                                <p className="text-sm text-foreground">{normalized.explanation}</p>
                              )}
                              {activeCard.example_sentence &&
                                activeCard.example_sentence !== normalized.targetAnswer && (
                                  <p className="text-xs text-muted-foreground">
                                    Ví dụ: “{activeCard.example_sentence}”
                                  </p>
                                )}
                            </div>
                          )}
                        </div>
                      )}

                      {studyMode === 'mcq' && (
                        <div className="flex flex-col gap-4">
                          <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-medium text-muted-foreground">
                              Chọn đáp án đúng nhất
                            </span>
                            <p className="text-base font-semibold leading-relaxed text-foreground">
                              {normalized.isTakeaway
                                ? normalized.explanation
                                : normalized.promptFront}
                            </p>
                          </div>

                          {!mcqChoices ? (
                            <div className="flex flex-col items-start gap-3 rounded-2xl border border-dashed border-border bg-muted/25 p-4">
                              <p className="text-xs text-muted-foreground">
                                Cần ít nhất 4 thẻ có đáp án khác nhau trong danh sách để tạo trắc
                                nghiệm 4 lựa chọn.
                              </p>
                              <div className="flex flex-wrap gap-2">
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setStudyMode('flashcard')}
                                >
                                  Chuyển sang Lật thẻ
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => setStudyMode('cloze')}
                                >
                                  Chuyển sang Điền khuyết
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              {mcqChoices.map((choice, optIdx) => {
                                const letter = String.fromCharCode(65 + optIdx);
                                const isPicked = chosenMcqId === choice.id;
                                const showResult = Boolean(chosenMcqId);
                                return (
                                  <button
                                    key={choice.id}
                                    type="button"
                                    disabled={showResult}
                                    onClick={() =>
                                      setSelectedMcq((prev) => ({
                                        ...prev,
                                        [activeCard.id]: choice.id,
                                      }))
                                    }
                                    className={cn(
                                      'flex min-h-11 items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
                                      !showResult
                                        ? 'cursor-pointer border-border bg-card text-foreground hover:bg-muted/45'
                                        : choice.isCorrect
                                          ? 'border-status-success-border bg-status-success-bg text-status-success-fg font-semibold'
                                          : isPicked
                                            ? 'border-status-danger-border bg-status-danger-bg text-status-danger-fg'
                                            : 'border-border/60 bg-muted/25 text-muted-foreground',
                                    )}
                                  >
                                    <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-current/25 text-xs font-bold">
                                      {letter}
                                    </span>
                                    <span className="min-w-0 flex-1">{choice.text}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {chosenMcqObj && (
                            <div
                              className={cn(
                                'rounded-2xl border p-3.5 text-sm',
                                chosenMcqObj.isCorrect
                                  ? 'border-status-success-border bg-status-success-bg/70 text-status-success-fg'
                                  : 'border-status-danger-border bg-status-danger-bg/70 text-status-danger-fg',
                              )}
                            >
                              <strong className="font-semibold">
                                {chosenMcqObj.isCorrect
                                  ? 'Chính xác! '
                                  : `Chưa đúng — Đáp án là "${normalized.targetAnswer}". `}
                              </strong>
                              {normalized.explanation !== normalized.targetAnswer && (
                                <span className="text-foreground">{normalized.explanation}</span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {studyMode === 'cloze' && clozePrompt && (
                        <div className="flex flex-col gap-4">
                          <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-medium text-muted-foreground">
                              Tự gõ đáp án chuẩn
                            </span>
                            <p className="text-base font-semibold leading-relaxed text-foreground">
                              {clozePrompt.prompt}
                            </p>
                            {clozePrompt.hint && (
                              <span className="text-xs text-muted-foreground">
                                Gợi ý: {clozePrompt.hint}
                              </span>
                            )}
                          </div>

                          <form
                            className="flex flex-col gap-2 sm:flex-row sm:items-center"
                            onSubmit={(event) => {
                              event.preventDefault();
                              setClozeChecked((prev) => ({
                                ...prev,
                                [activeCard.id]: true,
                              }));
                            }}
                          >
                            <Input
                              aria-label="Nhập đáp án điền khuyết"
                              value={clozeValue}
                              disabled={isClozeSubmitted}
                              onChange={(event) =>
                                setClozeInputs((prev) => ({
                                  ...prev,
                                  [activeCard.id]: event.target.value,
                                }))
                              }
                              placeholder="Gõ cụm từ hoặc câu đúng…"
                              className="flex-1"
                            />
                            <Button
                              type="submit"
                              variant="outline"
                              disabled={isClozeSubmitted || !clozeValue.trim()}
                            >
                              <IconCheck data-icon="inline-start" aria-hidden="true" />
                              <span>Kiểm tra</span>
                            </Button>
                          </form>

                          {isClozeSubmitted && (
                            <div
                              className={cn(
                                'rounded-2xl border p-3.5 text-sm',
                                isClozeCorrect
                                  ? 'border-status-success-border bg-status-success-bg/70 text-status-success-fg'
                                  : 'border-status-warning-border bg-status-warning-bg/70 text-status-warning-fg',
                              )}
                            >
                              <strong className="font-semibold">
                                {isClozeCorrect
                                  ? 'Chính xác! '
                                  : `Đáp án gợi ý: "${clozePrompt.answer}". `}
                              </strong>
                              {activeCard.example_sentence && (
                                <span className="text-foreground">
                                  Ví dụ: “{activeCard.example_sentence}”
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                      {activeCardReadyToRate && (
                        <FsrsRatingButtons
                          card={activeCard}
                          busy={reviewAction.busy}
                          recommended={recommendedRating}
                          onRate={submitReview}
                        />
                      )}
                    </article>
                  </div>
                );
              })()
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {items.map((card) => {
                  const isRevealed = Boolean(revealedIds[card.id]);
                  const normalized = normalizeReviewCard(card);
                  const skillTheme = LEARNER_SKILL_META[card.skill];
                  return (
                    <article
                      key={card.id}
                      className="flex flex-col justify-between gap-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs"
                      data-testid="fsrs-review-card"
                    >
                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant="outline"
                            className={skillTheme.chipClass}
                            icon={renderSkillIcon(card.skill, 13)}
                          >
                            <span>{skillNames[card.skill]}</span>
                          </Badge>
                          <Badge variant="outline">{CATEGORY_LABELS[card.category]}</Badge>
                          <Badge variant="secondary">{SOURCE_LABELS[card.source_type]}</Badge>
                          <CardStatusBadge card={card} />
                        </div>

                        <div className="flex flex-col gap-1">
                          <span className="text-xs font-medium text-muted-foreground">
                            Mặt trước
                          </span>
                          <p className="text-sm font-semibold text-foreground">
                            {card.prompt_front}
                          </p>
                        </div>

                        {isRevealed && (
                          <div
                            className="flex flex-col gap-1.5 rounded-xl border border-border/80 bg-muted/35 p-3"
                            data-testid="fsrs-card-back"
                          >
                            <p className="text-sm font-semibold text-primary">
                              {normalized.targetAnswer}
                            </p>
                            {normalized.explanation !== normalized.targetAnswer && (
                              <p className="text-xs text-foreground">{normalized.explanation}</p>
                            )}
                            {card.example_sentence && (
                              <p className="text-xs text-muted-foreground">
                                Ví dụ: “{card.example_sentence}”
                              </p>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-col gap-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => toggleReveal(card.id)}
                          >
                            <IconCards data-icon="inline-start" aria-hidden="true" />
                            <span>{isRevealed ? 'Ẩn đáp án' : 'Lật xem đáp án'}</span>
                          </Button>
                          {ttsSupported && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => speakEnglishSample(normalized.ttsText)}
                            >
                              <IconVolume data-icon="inline-start" aria-hidden="true" />
                              <span>Nghe</span>
                            </Button>
                          )}
                        </div>

                        {isRevealed && card.status !== 'archived' && (
                          <FsrsRatingButtons
                            card={card}
                            busy={reviewAction.busy}
                            onRate={submitReview}
                          />
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        <PageControls
          label="Trang bộ thẻ ôn tập"
          previous={pages.previous}
          next={nextCursor ? () => pages.next(nextCursor) : undefined}
        />
      </CardContent>
    </Card>
  );
}
