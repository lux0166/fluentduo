import { useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import {
  IconArchive,
  IconBook2,
  IconCards,
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconEdit,
  IconFolderPlus,
  IconList,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconSparkles,
  IconVolume,
} from '@tabler/icons-react';
import { collectPages, listPath, request, useAction, useLoad } from './api';
import type { Input as ApiInput, Output } from './api';
import { assessmentSkills, skillNames } from './assessment-data';
import type { Skill } from './assessment-data';
import { usePageCursor } from './cursor-history';
import { errorMessage } from './copy';
import { fullDay } from './dates';
import {
  buildClozePrompt,
  buildMcqChoices,
  buildMcqDistractorPool,
  checkClozeAnswer,
  formatFsrsIntervalLabel,
  fsrsStateLabel,
  mergeReviewCardPool,
  normalizeReviewCard,
} from './learner-fsrs-utils';
import type { FsrsRating, StudyMode } from './learner-fsrs-utils';
import {
  computeReviewDeckKpis,
  filterNotebookCards,
  formatNotebookSourceBadge,
  type NotebookFilter,
  type VocabDeckKpiSource,
} from './learner-dashboard-analytics-utils';
import { LEARNER_SKILL_META, renderSkillIcon } from './learner-skill-meta';
import { GrammarGuideSheet } from '@/components/grammar-guide-sheet';
import {
  findGrammarGuideForTag,
  getGrammarGuideById,
  type GrammarGuide,
} from '@/lib/grammar-guide-catalog';
import {
  buildVocabDeckList,
  filterCardsByDeckSelection,
  mergeCustomDeckNames,
  readCustomVocabDecks,
  saveCustomVocabDeck,
  type VocabDeckSelection,
} from './lib/dictionary-api';
import { cn } from './lib/utils';
import { PracticeActiveRecall } from './practice-recall-panel';
import type { RecallMode } from './practice-active-recall';
import type { PlanGoalOption } from './practice-card-editor';
import { Empty, Field, LoadState, Modal, Notice, PageControls, useFormFocusVisibility } from './ui';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { InfoTip } from '@/components/ui/info-tip';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Progress } from '@/components/ui/progress';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

type ReviewCardListResponse = Output<'/api/v1/ai-practice/review-cards'>;
type ReviewCard = ReviewCardListResponse['items'][number];
type CreateCardBody = ApiInput<'/api/v1/ai-practice/review-cards', 'post'>;
type PatchCardBody = ApiInput<'/api/v1/ai-practice/review-cards/{id}', 'patch'>;
type CardCategory = CreateCardBody['category'];
type ReviewCardDecisionResponse = Output<
  '/api/v1/ai-practice/review-cards/{id}/reviews',
  'post',
  200
>;
type ReviewCardMutationResponse = Output<'/api/v1/ai-practice/review-cards', 'post', 201>;

const CREATE_NEW_DECK_SENTINEL = '__create_new_deck__';

const CARD_CATEGORY_OPTIONS: ReadonlyArray<{ value: CardCategory; label: string }> = [
  { value: 'vocabulary', label: 'Từ vựng' },
  { value: 'grammar', label: 'Ngữ pháp' },
  { value: 'pronunciation', label: 'Phát âm' },
  { value: 'fluency', label: 'Độ trôi chảy' },
  { value: 'comprehension', label: 'Hiểu nội dung' },
  { value: 'coherence', label: 'Mạch lạc' },
];

const NOTEBOOK_FILTER_OPTIONS: ReadonlyArray<{
  value: NotebookFilter;
  label: string;
}> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'vocabulary', label: 'Từ vựng' },
  { value: 'errors_grammar', label: 'Lỗi & Ngữ pháp' },
  { value: 'with_notes', label: 'Có ghi chú' },
];

const CATEGORY_LABELS: Record<ReviewCard['category'], string> = {
  pronunciation: 'Phát âm',
  grammar: 'Ngữ pháp',
  vocabulary: 'Từ vựng',
  fluency: 'Độ trôi chảy',
  comprehension: 'Hiểu nội dung',
  coherence: 'Mạch lạc',
};

function resolveGrammarGuideForCard(card: ReviewCard): GrammarGuide | null {
  const isGrammarOrError =
    card.category === 'grammar' ||
    card.category === 'pronunciation' ||
    card.category === 'coherence' ||
    card.category === 'fluency' ||
    card.source_type === 'lesson_error' ||
    card.source_type === 'exam_error' ||
    card.source_type === 'homework_error' ||
    card.source_type === 'ai_practice_error';
  if (!isGrammarOrError) return null;

  return (
    findGrammarGuideForTag(card.prompt_front) ??
    findGrammarGuideForTag(card.answer_back) ??
    findGrammarGuideForTag(CATEGORY_LABELS[card.category]) ??
    (card.category === 'grammar' ? getGrammarGuideById('verb-tenses') : null) ??
    (card.category === 'fluency' ? getGrammarGuideById('coherence-linking') : null)
  );
}

function CardCategoryControl({
  card,
  onOpenGuide,
}: {
  card: ReviewCard;
  onOpenGuide: (guide: GrammarGuide, sourceTag: string) => void;
}) {
  const label = CATEGORY_LABELS[card.category];
  const guide = resolveGrammarGuideForCard(card);
  if (!guide) {
    return <Badge variant="outline">{label}</Badge>;
  }
  return (
    <button
      type="button"
      data-testid="notebook-grammar-tag-btn"
      aria-label={`Mở cẩm nang ngữ pháp: ${guide.shortLabel}`}
      onClick={() => onOpenGuide(guide, label)}
      className="group -my-2 inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full bg-transparent px-0.5 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="inline-flex items-center gap-1 rounded-full border border-[color:var(--learner-accent-border)] bg-learner-accent-soft px-2.5 py-0.5 text-xs font-medium text-[color:var(--learner-accent-ink)] transition-colors group-hover:bg-learner-teal-soft">
        <IconBook2 size={13} stroke={1.8} aria-hidden="true" />
        <span>{label}</span>
      </span>
    </button>
  );
}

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

  const statusLabel =
    card.status === 'mastered'
      ? 'Thành thạo'
      : card.is_due
        ? 'Đến hạn'
        : `Hẹn ${fullDay(card.due_at)}`;

  const badgeLabel =
    typeof stability === 'number' && typeof retrievability === 'number' && stability > 0
      ? card.status === 'mastered'
        ? `Độ nhớ ${Math.round(retrievability * 100)}% · Thành thạo`
        : card.is_due
          ? `Độ nhớ ${Math.round(retrievability * 100)}% · Đến hạn`
          : `Độ nhớ ${Math.round(retrievability * 100)}% · Ôn lại sau ${Math.max(1, Math.round(stability))} ngày`
      : state
        ? `${fsrsStateLabel(state)} (Mức ${card.leitner_box}/5) · ${statusLabel}`
        : `Mức ${card.leitner_box}/5 · ${statusLabel}`;

  return (
    <Badge
      variant={card.status === 'mastered' ? 'success' : card.is_due ? 'warning' : 'secondary'}
      className="tabular-nums"
    >
      {badgeLabel}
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

function DeckReviewCardModal({
  enrollmentId,
  editingCard,
  initialGoalId,
  initialDeckName,
  availableDecks,
  planGoals,
  onClose,
  onSaved,
}: {
  enrollmentId: string;
  editingCard?: ReviewCard | undefined;
  initialGoalId?: string | undefined;
  initialDeckName?: string | undefined;
  availableDecks: readonly string[];
  planGoals: readonly PlanGoalOption[];
  onClose: () => void;
  onSaved: (savedDeckName?: string, savedCard?: ReviewCard) => void;
}) {
  const isEditing = Boolean(editingCard);
  const isSyncedCard = Boolean(editingCard && editingCard.source_type !== 'learner_saved');
  const action = useAction();
  const visibility = useFormFocusVisibility();
  const formRef = useRef<HTMLFormElement>(null);

  const [promptFront, setPromptFront] = useState(editingCard?.prompt_front ?? '');
  const [answerBack, setAnswerBack] = useState(editingCard?.answer_back ?? '');
  const [exampleSentence, setExampleSentence] = useState(editingCard?.example_sentence ?? '');
  const [skill, setSkill] = useState<Skill>(editingCard?.skill ?? 'speaking');
  const [category, setCategory] = useState<CardCategory>(editingCard?.category ?? 'vocabulary');
  const [goalId, setGoalId] = useState<string>(
    editingCard?.learning_plan_item_id ?? initialGoalId ?? '',
  );
  const [deckChoice, setDeckChoice] = useState<string>(
    editingCard?.deck_name ?? initialDeckName ?? '',
  );
  const [newDeckDraft, setNewDeckDraft] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!isSyncedCard) {
      const frontTrimmed = promptFront.trim();
      const backTrimmed = answerBack.trim();
      const exampleTrimmed = exampleSentence.trim();
      if (!frontTrimmed || frontTrimmed.length > 500) {
        next.prompt_front = 'Nhập từ, cụm từ hoặc lỗi cần nhớ (từ 1 đến 500 ký tự).';
      }
      if (!backTrimmed || backTrimmed.length > 1000) {
        next.answer_back = 'Nhập nghĩa hoặc cách diễn đạt đúng (từ 1 đến 1.000 ký tự).';
      }
      if (exampleTrimmed.length > 500) {
        next.example_sentence = 'Câu ví dụ không được vượt quá 500 ký tự.';
      }
    }
    if (deckChoice === CREATE_NEW_DECK_SENTINEL && !newDeckDraft.trim()) {
      next.deck_name = 'Nhập tên bộ thẻ mới (tối đa 80 ký tự).';
    }
    setErrors(next);
    const firstKey = Object.keys(next)[0];
    if (firstKey) {
      document.getElementById(`card-editor-${firstKey}`)?.focus();
      return false;
    }
    return true;
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (action.busy || !validate()) return;

    const resolvedDeck =
      deckChoice === CREATE_NEW_DECK_SENTINEL
        ? newDeckDraft.trim().slice(0, 80)
        : deckChoice.trim().slice(0, 80);

    void action.run(
      async () => {
        if (editingCard) {
          const nextExample = exampleSentence.trim() || null;
          const nextGoal = goalId || null;
          const body: PatchCardBody = isSyncedCard
            ? {
                version: editingCard.version ?? 1,
                learning_plan_item_id: nextGoal,
                deck_name: resolvedDeck || null,
              }
            : {
                version: editingCard.version ?? 1,
                prompt_front: promptFront.trim(),
                answer_back: answerBack.trim(),
                example_sentence: nextExample,
                skill,
                category,
                learning_plan_item_id: nextGoal,
                deck_name: resolvedDeck || null,
              };
          const updated = await action.send<ReviewCardMutationResponse>(
            `/ai-practice/review-cards/${editingCard.id}`,
            { method: 'PATCH', body },
          );
          onSaved(resolvedDeck || undefined, updated?.card);
          return;
        }

        const createBody: CreateCardBody = {
          enrollment_id: enrollmentId,
          skill,
          category,
          prompt_front: promptFront.trim(),
          answer_back: answerBack.trim(),
          ...(exampleSentence.trim() ? { example_sentence: exampleSentence.trim() } : {}),
          ...(goalId ? { learning_plan_item_id: goalId } : {}),
          ...(resolvedDeck ? { deck_name: resolvedDeck } : {}),
        };
        const created = await action.send<ReviewCardMutationResponse>(
          '/ai-practice/review-cards',
          { method: 'POST', body: createBody },
          true,
        );
        onSaved(resolvedDeck || undefined, created?.card);
      },
      (caught) => errorMessage(caught),
    );
  }

  return (
    <Modal
      title={isEditing ? 'Chỉnh sửa thẻ từ vựng' : 'Thêm thẻ vào sổ từ'}
      initialFocusId={isSyncedCard ? 'card-editor-deck' : 'card-editor-prompt_front'}
      busy={action.busy}
      close={onClose}
    >
      <form
        ref={formRef}
        className="record-modal-form"
        noValidate
        {...visibility}
        onSubmit={handleSubmit}
      >
        {action.error && <Notice error>{action.error}</Notice>}

        <Field
          id="card-editor-prompt_front"
          label="Mặt trước (Từ / cụm từ / lỗi cần nhớ)"
          error={errors.prompt_front}
        >
          <textarea
            id="card-editor-prompt_front"
            rows={2}
            maxLength={500}
            disabled={action.busy || isSyncedCard}
            value={promptFront}
            onChange={(event) => setPromptFront(event.target.value)}
          />
        </Field>

        <Field
          id="card-editor-answer_back"
          label="Mặt sau (Nghĩa / diễn đạt chuẩn & giải thích)"
          error={errors.answer_back}
        >
          <textarea
            id="card-editor-answer_back"
            rows={3}
            maxLength={1000}
            disabled={action.busy || isSyncedCard}
            value={answerBack}
            onChange={(event) => setAnswerBack(event.target.value)}
          />
        </Field>

        <Field
          id="card-editor-example_sentence"
          label="Câu ví dụ chuẩn (tùy chọn)"
          help="Giúp tạo bài tập điền từ (cloze) và phát âm mẫu."
          error={errors.example_sentence}
        >
          <input
            id="card-editor-example_sentence"
            type="text"
            maxLength={500}
            disabled={action.busy || isSyncedCard}
            value={exampleSentence}
            onChange={(event) => setExampleSentence(event.target.value)}
          />
        </Field>

        <Field id="card-editor-deck" label="Bộ thẻ (tùy chọn)" error={errors.deck_name}>
          <select
            id="card-editor-deck"
            disabled={action.busy}
            value={deckChoice}
            onChange={(event) => setDeckChoice(event.target.value)}
          >
            <option value="">Sổ tay chung</option>
            {availableDecks.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
            <option value={CREATE_NEW_DECK_SENTINEL}>Tạo bộ thẻ mới…</option>
          </select>
        </Field>

        {deckChoice === CREATE_NEW_DECK_SENTINEL && (
          <Field id="card-editor-deck_name" label="Tên bộ thẻ mới" error={errors.deck_name}>
            <input
              id="card-editor-deck_name"
              type="text"
              maxLength={80}
              disabled={action.busy}
              value={newDeckDraft}
              placeholder="Ví dụ: IELTS Speaking"
              onChange={(event) => setNewDeckDraft(event.target.value)}
            />
          </Field>
        )}

        <div className="form-grid">
          <Field id="card-editor-skill" label="Kỹ năng">
            <select
              id="card-editor-skill"
              disabled={action.busy || isSyncedCard}
              value={skill}
              onChange={(event) => setSkill(event.target.value as Skill)}
            >
              {assessmentSkills.map((value) => (
                <option key={value} value={value}>
                  {skillNames[value]}
                </option>
              ))}
            </select>
          </Field>

          <Field id="card-editor-category" label="Phân loại">
            <select
              id="card-editor-category"
              disabled={action.busy || isSyncedCard}
              value={category}
              onChange={(event) => setCategory(event.target.value as CardCategory)}
            >
              {CARD_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {(planGoals.length > 0 || goalId) && (
          <Field id="card-editor-goal" label="Gắn với mục tiêu lộ trình (tùy chọn)">
            <select
              id="card-editor-goal"
              disabled={action.busy}
              value={goalId}
              onChange={(event) => setGoalId(event.target.value)}
            >
              <option value="">Không gắn mục tiêu cụ thể</option>
              {goalId && !planGoals.some((goal) => goal.id === goalId) && (
                <option value={goalId}>Mục tiêu lộ trình đang gắn</option>
              )}
              {planGoals.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  Mục tiêu {goal.sequence_no} ({skillNames[goal.skill]}): {goal.objective}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="form-actions">
          <button
            type="button"
            className="button secondary"
            disabled={action.busy}
            onClick={onClose}
          >
            Hủy
          </button>
          <button type="submit" className="button primary" disabled={action.busy}>
            {action.busy ? 'Đang lưu…' : isEditing ? 'Lưu thay đổi' : 'Lưu vào sổ từ'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function PracticeReviewDeck({
  enrollmentId,
  initialSkill = '',
  initialSourceType = '',
  onReviewed,
  initialDueOnly = false,
  initialGoalId = '',
  initialDeckName = '',
  planGoals = [],
  vocabDeck = null,
  canMutate = true,
  initialViewMode = 'focus',
}: {
  enrollmentId: string;
  initialSkill?: Skill | '';
  initialSourceType?: ReviewCard['source_type'] | '';
  onReviewed?: (() => void) | undefined;
  initialDueOnly?: boolean;
  initialGoalId?: string | undefined;
  initialDeckName?: string | undefined;
  planGoals?: readonly PlanGoalOption[];
  vocabDeck?: VocabDeckKpiSource | null | undefined;
  canMutate?: boolean;
  initialViewMode?: 'focus' | 'list';
}) {
  const [dueOnly, setDueOnly] = useState(initialDueOnly);
  const [skill, setSkill] = useState<Skill | ''>(initialSkill);
  const [status, setStatus] = useState<ReviewCard['status'] | ''>('');
  const [sourceType, setSourceType] = useState<ReviewCard['source_type'] | ''>(initialSourceType);
  const [goalId, setGoalId] = useState<string>(initialGoalId);
  const [deckSelection, setDeckSelection] = useState<VocabDeckSelection>(() =>
    initialDeckName ? { kind: 'custom', name: initialDeckName } : { kind: 'all' },
  );
  const [customDecks, setCustomDecks] = useState<string[]>(() =>
    readCustomVocabDecks(enrollmentId),
  );
  const [allDeckItems, setAllDeckItems] = useState<ReviewCard[]>([]);
  const [catalogLoadedForEnrollment, setCatalogLoadedForEnrollment] = useState<string | null>(null);
  const [catalogRefreshTick, setCatalogRefreshTick] = useState(0);
  const pendingCatalogMutationsRef = useRef<Map<string, ReviewCard>>(new Map());
  const [createDeckOpen, setCreateDeckOpen] = useState(false);
  const [newDeckName, setNewDeckName] = useState('');
  const [newDeckError, setNewDeckError] = useState('');
  const [notebookFilter, setNotebookFilter] = useState<NotebookFilter>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'focus' | 'list'>(initialViewMode);
  const [studyMode, setStudyMode] = useState<StudyMode>('flashcard');
  const [focusIndex, setFocusIndex] = useState(0);
  const [activeGrammarGuide, setActiveGrammarGuide] = useState<{
    guide: GrammarGuide;
    sourceTag: string;
  } | null>(null);

  useEffect(() => {
    pendingCatalogMutationsRef.current.clear();
    setCustomDecks(readCustomVocabDecks(enrollmentId));
    setAllDeckItems([]);
    setCatalogLoadedForEnrollment(null);
  }, [enrollmentId]);

  useEffect(() => {
    if (initialDeckName) {
      setDeckSelection({ kind: 'custom', name: initialDeckName });
    }
  }, [initialDeckName]);

  useEffect(() => {
    if (initialSkill) {
      setSkill(initialSkill);
      setFocusIndex(0);
    }
  }, [initialSkill]);

  useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);

  useEffect(() => {
    if (initialSourceType) {
      setSourceType(initialSourceType);
      setFocusIndex(0);
    }
  }, [initialSourceType]);

  const pages = usePageCursor();
  const [revealedIds, setRevealedIds] = useState<Record<string, boolean>>({});
  const [selectedMcq, setSelectedMcq] = useState<Record<string, string>>({});
  const [clozeInputs, setClozeInputs] = useState<Record<string, string>>({});
  const [clozeChecked, setClozeChecked] = useState<Record<string, boolean>>({});
  const [lastFeedback, setLastFeedback] = useState('');
  const [editorState, setEditorState] = useState<{ open: boolean; card?: ReviewCard }>({
    open: false,
  });
  const reviewAction = useAction();

  useEffect(() => {
    setDueOnly(initialDueOnly);
    pages.reset();
  }, [initialDueOnly]);

  useEffect(() => {
    setGoalId(initialGoalId);
    pages.reset();
  }, [initialGoalId]);

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === searchQuery) return;
    const handle = window.setTimeout(() => {
      setSearchQuery(trimmed);
      pages.reset();
    }, 250);
    return () => window.clearTimeout(handle);
  }, [searchInput, searchQuery]);

  const path = listPath('/ai-practice/review-cards', {
    enrollment_id: enrollmentId,
    limit: '20',
    due_only: dueOnly ? 'true' : undefined,
    skill: skill || undefined,
    status: status || undefined,
    sort: 'due_asc',
    source_type: sourceType || undefined,
    learning_plan_item_id: goalId || undefined,
    deck_name: deckSelection.kind === 'custom' ? deckSelection.name : undefined,
    q: searchQuery || undefined,
    cursor: pages.cursor,
  });
  const { result, reload } = useLoad(path, (signal) =>
    request<ReviewCardListResponse>(path, { signal }),
  );
  const nextCursor = result.state === 'ready' ? result.data.next_cursor : null;
  const rawItems: ReviewCard[] = result.state === 'ready' ? result.data.items : [];
  const isUnfilteredAllDeckQuery =
    !dueOnly &&
    !skill &&
    !status &&
    !sourceType &&
    !goalId &&
    !searchQuery &&
    deckSelection.kind === 'all' &&
    !pages.cursor;

  useEffect(() => {
    if (result.state !== 'ready') return;
    if (isUnfilteredAllDeckQuery && result.data.next_cursor === null) {
      pendingCatalogMutationsRef.current.clear();
      setAllDeckItems(result.data.items);
      setCatalogLoadedForEnrollment(enrollmentId);
      return;
    }
    if (result.data.items.length > 0) {
      setAllDeckItems((prev) => mergeReviewCardPool(prev, result.data.items));
    }
  }, [result, isUnfilteredAllDeckQuery, enrollmentId]);

  const needsCatalogFetch =
    catalogLoadedForEnrollment !== enrollmentId &&
    (!isUnfilteredAllDeckQuery || (result.state === 'ready' && result.data.next_cursor !== null));

  useEffect(() => {
    if (!needsCatalogFetch) return;
    const controller = new AbortController();
    void collectPages<ReviewCard>(
      '/ai-practice/review-cards',
      {
        enrollment_id: enrollmentId,
        limit: '100',
        sort: 'due_asc',
      },
      controller.signal,
      5,
    )
      .then((fetchedItems) => {
        if (controller.signal.aborted) return;
        const pendingMutations = Array.from(pendingCatalogMutationsRef.current.values());
        pendingCatalogMutationsRef.current.clear();
        setAllDeckItems(
          pendingMutations.length > 0
            ? mergeReviewCardPool(fetchedItems, pendingMutations)
            : fetchedItems,
        );
        setCatalogLoadedForEnrollment(enrollmentId);
      })
      .catch(() => {
        // Keep current filtered items if catalog prefetch fails.
      });
    return () => controller.abort();
  }, [needsCatalogFetch, enrollmentId, catalogRefreshTick]);

  const deckCatalogItems = allDeckItems.length > 0 ? allDeckItems : rawItems;

  function recordCatalogCardMutation(card: ReviewCard) {
    pendingCatalogMutationsRef.current.set(card.id, card);
    setAllDeckItems((prev) => mergeReviewCardPool(prev, [card]));
  }

  function invalidateCatalogAndReload() {
    pendingCatalogMutationsRef.current.clear();
    setCatalogLoadedForEnrollment(null);
    setCatalogRefreshTick((tick) => tick + 1);
    reload();
  }

  const deckListItems = useMemo(
    () => buildVocabDeckList(deckCatalogItems, customDecks),
    [deckCatalogItems, customDecks],
  );
  const allDeckNames = useMemo(
    () =>
      deckListItems
        .filter((d): d is typeof d & { name: string } => d.kind === 'custom' && Boolean(d.name))
        .map((d) => d.name),
    [deckListItems],
  );

  const deckFilteredItems = filterCardsByDeckSelection(rawItems, deckSelection);
  const items = filterNotebookCards(deckFilteredItems, notebookFilter);
  const mcqPool = useMemo(() => buildMcqDistractorPool(items, allDeckItems), [items, allDeckItems]);
  const safeIndex = items.length > 0 ? Math.min(focusIndex, items.length - 1) : 0;
  const activeCard = items[safeIndex];
  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  function toggleReveal(cardId: string) {
    setRevealedIds((prev) => ({ ...prev, [cardId]: !prev[cardId] }));
  }

  function revealCard(cardId: string) {
    setRevealedIds((prev) => (prev[cardId] ? prev : { ...prev, [cardId]: true }));
  }

  function submitReview(card: ReviewCard, rating: FsrsRating, recallMode: RecallMode = 'flip') {
    setLastFeedback('');
    void reviewAction.run(
      async () => {
        const res = await reviewAction.send<ReviewCardDecisionResponse>(
          `/ai-practice/review-cards/${encodeURIComponent(card.id)}/reviews`,
          {
            method: 'POST',
            body: { rating, recall_mode: recallMode },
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
            : `Đã cập nhật lịch ôn (Mức ${res.previous_box} → ${res.next_box}). Hẹn ôn lại sau ${intervalLabel}.`,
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
        if (res?.card) {
          recordCatalogCardMutation(res.card);
        }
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
    submitReview(card, rating, studyMode === 'cloze' ? 'cloze' : 'flip');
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

  function handleArchiveToggle(card: ReviewCard) {
    setLastFeedback('');
    const nextStatus = card.status === 'archived' ? 'active' : 'archived';
    void reviewAction.run(
      async () => {
        const res = await reviewAction.send<ReviewCardMutationResponse>(
          `/ai-practice/review-cards/${card.id}`,
          {
            method: 'PATCH',
            body: {
              status: nextStatus,
              version: card.version ?? 1,
            },
          },
        );
        if (res?.card) {
          recordCatalogCardMutation(res.card);
        }
        setLastFeedback(
          nextStatus === 'archived'
            ? 'Đã lưu trữ thẻ khỏi hàng đợi ôn tập.'
            : 'Đã khôi phục thẻ về hàng đợi ôn tập hôm nay.',
        );
        reload();
        onReviewed?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleSearchSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = searchInput.trim();
    if (trimmed !== searchQuery) {
      setSearchQuery(trimmed);
      setFocusIndex(0);
      pages.reset();
    }
  }

  function handleMoveCardToDeck(card: ReviewCard, nextDeckName: string) {
    const cleanDeck = nextDeckName.trim().slice(0, 80) || null;
    if ((card.deck_name ?? null) === cleanDeck) return;
    setLastFeedback('');
    void reviewAction.run(
      async () => {
        const body: PatchCardBody = {
          version: card.version ?? 1,
          deck_name: cleanDeck,
        };
        const res = await reviewAction.send<ReviewCardMutationResponse>(
          `/ai-practice/review-cards/${card.id}`,
          {
            method: 'PATCH',
            body,
          },
        );
        if (res?.card) {
          recordCatalogCardMutation(res.card);
        }
        if (cleanDeck) {
          const storedDecks = saveCustomVocabDeck(enrollmentId, cleanDeck);
          setCustomDecks((prev) => mergeCustomDeckNames(prev, storedDecks));
        }
        setLastFeedback(
          cleanDeck ? `Đã chuyển thẻ vào bộ "${cleanDeck}".` : 'Đã chuyển thẻ về Sổ tay chung.',
        );
        reload();
        onReviewed?.();
      },
      (caught) => errorMessage(caught),
    );
  }

  function handleCreateDeckSubmit(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = newDeckName.trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!trimmed) {
      setNewDeckError('Nhập tên bộ thẻ (tối đa 80 ký tự).');
      return;
    }
    if (allDeckNames.some((existing) => existing.toLowerCase() === trimmed.toLowerCase())) {
      setNewDeckError('Tên bộ thẻ này đã tồn tại.');
      return;
    }
    const nextDecks = saveCustomVocabDeck(enrollmentId, trimmed);
    setCustomDecks((prev) => mergeCustomDeckNames(prev, nextDecks));
    setDeckSelection({ kind: 'custom', name: trimmed });
    setFocusIndex(0);
    pages.reset();
    setNewDeckName('');
    setNewDeckError('');
    setCreateDeckOpen(false);
    setLastFeedback(`Đã tạo bộ thẻ "${trimmed}".`);
  }

  function handleUnifiedReviewToday() {
    setDeckSelection({ kind: 'all' });
    setNotebookFilter('all');
    setDueOnly(true);
    setViewMode('focus');
    setFocusIndex(0);
    pages.reset();
  }

  const hasFilters = Boolean(
    skill ||
    status ||
    sourceType ||
    goalId ||
    searchQuery ||
    notebookFilter !== 'all' ||
    deckSelection.kind !== 'all',
  );

  const summary = result.state === 'ready' ? result.data.summary : undefined;
  const kpis = computeReviewDeckKpis({
    summary,
    vocabDeck,
    cards: rawItems,
  });

  function openGrammarGuide(guide: GrammarGuide, sourceTag: string) {
    setActiveGrammarGuide({ guide, sourceTag });
  }

  function handleGrammarCardSaved() {
    setLastFeedback('Đã lưu điểm ngữ pháp vào sổ tay học tập.');
    invalidateCatalogAndReload();
    onReviewed?.();
  }

  return (
    <Card
      className="practice-jump-target overflow-hidden rounded-3xl border-border/80 bg-card shadow-xs"
      id="practice-review-deck"
      role="region"
      tabIndex={-1}
      aria-label="Sổ tay học tập và bộ thẻ ôn tập"
      data-testid="practice-review-deck"
    >
      <CardContent className="flex flex-col gap-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Sổ tay học tập
              </h2>
              <InfoTip label="Giải thích lịch ôn tập ngắt quãng">
                Hệ thống ước tính độ nhớ của từng thẻ để xếp thẻ sắp quên lên trước và giảm lượt ôn
                dư thừa.
              </InfoTip>
            </div>
            <p className="m-0 text-xs leading-relaxed text-muted-foreground">
              Từ sắp quên được nhắc trước, từ đã chắc sẽ giãn dần khoảng cách ôn.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canMutate && (
              <Button type="button" onClick={() => setEditorState({ open: true })}>
                <IconPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                <span>Thêm thẻ từ vựng</span>
              </Button>
            )}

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
              onClick={invalidateCatalogAndReload}
            >
              <IconRefresh aria-hidden="true" />
            </Button>
          </div>
        </div>

        <form className="deck-filter-grid" onSubmit={handleSearchSubmit}>
          <div className="deck-filter-search">
            <Field id="deck-search" label="Tìm trong sổ từ">
              <div className="deck-search-row">
                <Input
                  id="deck-search"
                  type="search"
                  maxLength={120}
                  placeholder="Tìm từ, cụm từ hoặc câu ví dụ…"
                  value={searchInput}
                  onChange={(event) => setSearchInput(event.target.value)}
                />
                <Button
                  type="submit"
                  variant="outline"
                  className="shrink-0 whitespace-nowrap"
                  aria-label="Tìm kiếm thẻ"
                >
                  <IconSearch data-icon="inline-start" aria-hidden="true" />
                  <span>Tìm</span>
                </Button>
              </div>
            </Field>
          </div>

          <Field id="deck-skill" label="Kỹ năng của thẻ">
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
          </Field>

          <Field id="deck-source" label="Nguồn thẻ">
            <NativeSelect
              id="deck-source"
              value={sourceType}
              onChange={(event) => {
                setSourceType(event.target.value as ReviewCard['source_type'] | '');
                setFocusIndex(0);
                pages.reset();
              }}
            >
              <option value="">Tất cả nguồn</option>
              <option value="learner_saved">Tự lưu</option>
              <option value="lesson_error">Buổi 1–1 (lỗi)</option>
              <option value="lesson_takeaway">Buổi 1–1 (cụm từ)</option>
              <option value="homework_error">Bài tập GV</option>
              <option value="teacher_pushed">Giảng viên gửi</option>
              <option value="exam_error">Luyện đề</option>
              <option value="ai_practice_error">Tự luyện AI &amp; Bài đọc</option>
            </NativeSelect>
          </Field>

          <Field id="deck-status" label="Trạng thái thẻ">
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
          </Field>

          {(planGoals.length > 0 || goalId) && (
            <Field id="deck-goal" label="Mục tiêu lộ trình">
              <NativeSelect
                id="deck-goal"
                value={goalId}
                onChange={(event) => {
                  setGoalId(event.target.value);
                  setFocusIndex(0);
                  pages.reset();
                }}
              >
                <option value="">Tất cả mục tiêu</option>
                {planGoals.map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    Mục tiêu {goal.sequence_no} ({skillNames[goal.skill]}): {goal.objective}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
        </form>

        {result.state !== 'ready' || !summary ? (
          <LoadState
            {...(result.state === 'error' && { message: result.message, retry: reload })}
          />
        ) : (
          <>
            <div className="flex flex-col gap-3 border-b border-border/70 pb-4">
              <div
                className="grid grid-cols-2 gap-2.5 lg:grid-cols-4"
                data-testid="fsrs-summary"
                role="group"
                aria-label="Tổng quan tiến độ ôn tập"
              >
                <div className="flex flex-col gap-0.5 rounded-2xl border border-border/80 bg-[color:var(--learner-surface-card)] px-3.5 py-2.5">
                  <span className="text-xs font-medium text-muted-foreground">Đến hạn hôm nay</span>
                  <strong className="text-xl font-bold tracking-tight text-primary tabular-nums">
                    {kpis.dueToday}
                    <span className="sr-only"> đến hạn</span>
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5 rounded-2xl border border-border/80 bg-[color:var(--learner-surface-card)] px-3.5 py-2.5">
                  <span className="text-xs font-medium text-muted-foreground">Đã ôn hôm nay</span>
                  <strong className="text-xl font-bold tracking-tight text-foreground tabular-nums">
                    {kpis.reviewedToday}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5 rounded-2xl border border-border/80 bg-[color:var(--learner-surface-card)] px-3.5 py-2.5">
                  <span className="text-xs font-medium text-muted-foreground">Đang học</span>
                  <strong className="text-xl font-bold tracking-tight text-foreground tabular-nums">
                    {kpis.learningCount}
                  </strong>
                </div>
                <div
                  className="flex flex-col gap-0.5 rounded-2xl border border-border/80 bg-[color:var(--learner-surface-card)] px-3.5 py-2.5"
                  data-testid="kpi-long-term-mastered"
                >
                  <span className="text-xs font-medium text-muted-foreground">
                    Đã thuộc lâu (≥ 21 ngày)
                  </span>
                  <strong className="text-xl font-bold tracking-tight text-status-success-fg tabular-nums">
                    {kpis.longTermMasteredCount}
                  </strong>
                </div>
              </div>

              <div
                className="flex flex-col gap-2.5 rounded-2xl border border-border/75 bg-muted/20 p-3.5"
                data-testid="vocab-decks-bar"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-foreground">Bộ từ của tôi</span>
                    <Button
                      type="button"
                      variant={deckSelection.kind === 'all' && dueOnly ? 'default' : 'outline'}
                      size="sm"
                      data-testid="unified-review-today-btn"
                      className="rounded-full px-3 text-xs"
                      onClick={handleUnifiedReviewToday}
                    >
                      <span>Ôn tập hôm nay</span>
                    </Button>
                  </div>
                  {canMutate && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid="create-deck-btn"
                      className="rounded-full px-3 text-xs"
                      onClick={() => {
                        setNewDeckError('');
                        setNewDeckName('');
                        setCreateDeckOpen(true);
                      }}
                    >
                      <IconFolderPlus data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                      <span>Tạo bộ thẻ</span>
                    </Button>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center gap-1.5"
                  role="group"
                  aria-label="Lọc theo bộ thẻ"
                >
                  <button
                    type="button"
                    aria-pressed={deckSelection.kind === 'all'}
                    data-testid="deck-filter-all"
                    onClick={() => {
                      setDeckSelection({ kind: 'all' });
                      setFocusIndex(0);
                      pages.reset();
                    }}
                    className={cn(
                      'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                      deckSelection.kind === 'all'
                        ? 'border-primary bg-primary font-semibold text-primary-foreground'
                        : 'border-border bg-card text-foreground hover:bg-muted',
                    )}
                  >
                    Tất cả bộ thẻ
                  </button>

                  {deckListItems.map((deckItem) => {
                    const isActive =
                      deckItem.kind === 'auto'
                        ? deckSelection.kind === 'auto' && deckSelection.key === deckItem.key
                        : deckSelection.kind === 'custom' &&
                          deckSelection.name.toLowerCase() === (deckItem.name ?? '').toLowerCase();
                    return (
                      <button
                        key={deckItem.id}
                        type="button"
                        aria-pressed={isActive}
                        data-testid={
                          deckItem.kind === 'custom'
                            ? 'deck-filter-custom'
                            : `deck-filter-${deckItem.key}`
                        }
                        data-deck-name={deckItem.name ?? undefined}
                        onClick={() => {
                          if (deckItem.kind === 'auto' && deckItem.key) {
                            setDeckSelection({ kind: 'auto', key: deckItem.key });
                          } else if (deckItem.name) {
                            setDeckSelection({ kind: 'custom', name: deckItem.name });
                          }
                          setFocusIndex(0);
                          pages.reset();
                        }}
                        className={cn(
                          'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-1.5 rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                          isActive
                            ? 'border-primary bg-primary font-semibold text-primary-foreground'
                            : 'border-border bg-card text-foreground hover:bg-muted',
                        )}
                      >
                        <span>{deckItem.label}</span>
                        {deckItem.count > 0 && (
                          <span className="tabular-nums opacity-80">({deckItem.count})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                className="flex flex-wrap items-center gap-1.5"
                role="group"
                aria-label="Lọc sổ tay học tập"
                data-testid="notebook-filter-pills"
              >
                {NOTEBOOK_FILTER_OPTIONS.map((opt) => {
                  const active = notebookFilter === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={active}
                      data-testid={`notebook-filter-${opt.value}`}
                      onClick={() => {
                        setNotebookFilter(opt.value);
                        setFocusIndex(0);
                      }}
                      className={cn(
                        'inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-full border px-3.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        active
                          ? 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft font-semibold text-[color:var(--learner-accent-ink)]'
                          : 'border-border bg-card text-foreground hover:bg-muted',
                      )}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {lastFeedback && <Notice>{lastFeedback}</Notice>}
            {reviewAction.error && <Notice error>{reviewAction.error}</Notice>}

            {items.length === 0 ? (
              <div className="flex flex-col items-start gap-3">
                <Empty>
                  {pages.cursor
                    ? 'Không còn thẻ ở trang này. Quay lại trang trước để xem các thẻ khác.'
                    : deckSelection.kind === 'custom'
                      ? `Bộ thẻ "${deckSelection.name}" chưa có thẻ nào. Bạn có thể chuyển thẻ có sẵn vào bộ này hoặc tra từ mới để lưu vào đây.`
                      : hasFilters
                        ? 'Không có thẻ khớp với bộ lọc.'
                        : dueOnly
                          ? 'Chưa có thẻ đến hạn hôm nay.'
                          : 'Chưa có thẻ ôn tập. Thẻ được tạo từ lỗi trong buổi học, từ vựng cần nhớ và bài tự luyện.'}
                </Empty>
                {deckSelection.kind === 'custom' && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-full"
                    data-testid="empty-deck-back-all-btn"
                    onClick={() => {
                      setDeckSelection({ kind: 'all' });
                      setFocusIndex(0);
                      pages.reset();
                    }}
                  >
                    Về Tất cả bộ thẻ để chuyển thẻ vào
                  </Button>
                )}
              </div>
            ) : viewMode === 'focus' && activeCard ? (
              (() => {
                const normalized = normalizeReviewCard(activeCard);
                const skillTheme = LEARNER_SKILL_META[activeCard.skill];
                const isRevealed = Boolean(revealedIds[activeCard.id]);
                const mcqChoices =
                  studyMode === 'mcq' ? buildMcqChoices(activeCard, mcqPool) : null;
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
                          <CardCategoryControl card={activeCard} onOpenGuide={openGrammarGuide} />
                          <Badge variant="secondary">{formatNotebookSourceBadge(activeCard)}</Badge>
                          {activeCard.deck_name && (
                            <Badge variant="outline" data-testid="card-deck-badge">
                              {activeCard.deck_name}
                            </Badge>
                          )}
                          <CardStatusBadge card={activeCard} />
                        </div>

                        {ttsSupported && (
                          <Button
                            type="button"
                            variant="outline"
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
                                  onClick={() => setStudyMode('flashcard')}
                                >
                                  Chuyển sang Lật thẻ
                                </Button>
                                <Button
                                  type="button"
                                  variant="outline"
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
                                  : `Chưa đúng. Đáp án là "${normalized.targetAnswer}". `}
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
                          onRate={(card, rating) =>
                            submitReview(card, rating, studyMode === 'cloze' ? 'cloze' : 'flip')
                          }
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
                  const skillTheme = LEARNER_SKILL_META[card.skill];
                  const linkedGoal = card.learning_plan_item_id
                    ? planGoals.find((g) => g.id === card.learning_plan_item_id)
                    : undefined;
                  return (
                    <article
                      key={card.id}
                      className="flex flex-col justify-between gap-4 rounded-2xl border border-border/80 bg-card p-4 shadow-2xs"
                      data-testid="leitner-review-card"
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
                          <CardCategoryControl card={card} onOpenGuide={openGrammarGuide} />
                          <Badge variant="secondary">{formatNotebookSourceBadge(card)}</Badge>
                          {card.deck_name && (
                            <Badge variant="outline" data-testid="card-deck-badge">
                              {card.deck_name}
                            </Badge>
                          )}
                          {linkedGoal && (
                            <Badge variant="outline">Mục tiêu {linkedGoal.sequence_no}</Badge>
                          )}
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

                        {card.example_sentence && (
                          <div
                            className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground"
                            data-testid="notebook-card-context"
                          >
                            <span className="font-medium text-foreground">Câu gốc: </span>
                            <span>“{card.example_sentence}”</span>
                          </div>
                        )}

                        {isRevealed && (
                          <div
                            className="flex flex-col gap-2 rounded-2xl border border-border/80 bg-muted/35 p-4"
                            data-testid="leitner-card-back"
                          >
                            <span className="text-xs font-medium text-muted-foreground">
                              Đáp án &amp; giải thích
                            </span>
                            <p className="text-sm font-medium text-foreground">
                              {card.answer_back}
                            </p>
                            {card.example_sentence && (
                              <p className="text-xs text-muted-foreground">
                                Ví dụ chuẩn: “{card.example_sentence}”
                              </p>
                            )}
                          </div>
                        )}

                        <PracticeActiveRecall
                          card={card}
                          isRevealed={isRevealed}
                          busy={reviewAction.busy}
                          onToggleReveal={() => toggleReveal(card.id)}
                          onReveal={() => revealCard(card.id)}
                          onRate={(rating, recallMode) => submitReview(card, rating, recallMode)}
                        />
                      </div>

                      {canMutate && (
                        <div className="deck-card-manage-row flex flex-wrap items-center gap-2">
                          <div className="min-w-[140px]">
                            <NativeSelect
                              aria-label={`Chuyển bộ thẻ cho ${card.prompt_front.slice(0, 32)}`}
                              data-testid="card-move-deck-select"
                              disabled={reviewAction.busy}
                              value={card.deck_name ?? ''}
                              onChange={(event) => handleMoveCardToDeck(card, event.target.value)}
                              className="min-h-11 text-xs"
                            >
                              <option value="">Sổ tay chung</option>
                              {allDeckNames.map((deckName) => (
                                <option key={deckName} value={deckName}>
                                  {deckName}
                                </option>
                              ))}
                            </NativeSelect>
                          </div>
                          {card.source_type === 'learner_saved' && (
                            <Button
                              type="button"
                              variant="outline"
                              disabled={reviewAction.busy}
                              onClick={() => setEditorState({ open: true, card })}
                            >
                              <IconEdit data-icon="inline-start" aria-hidden="true" />
                              <span>Sửa thẻ</span>
                            </Button>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            disabled={reviewAction.busy}
                            onClick={() => handleArchiveToggle(card)}
                          >
                            <IconArchive data-icon="inline-start" aria-hidden="true" />
                            <span>{card.status === 'archived' ? 'Khôi phục' : 'Lưu trữ'}</span>
                          </Button>
                        </div>
                      )}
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

      {editorState.open && (
        <DeckReviewCardModal
          enrollmentId={enrollmentId}
          editingCard={editorState.card}
          initialGoalId={goalId || undefined}
          initialDeckName={
            !editorState.card && deckSelection.kind === 'custom' ? deckSelection.name : undefined
          }
          availableDecks={allDeckNames}
          planGoals={planGoals}
          onClose={() => setEditorState({ open: false })}
          onSaved={(savedDeckName, savedCard) => {
            if (savedCard) {
              recordCatalogCardMutation(savedCard);
            }
            if (savedDeckName) {
              const storedDecks = saveCustomVocabDeck(enrollmentId, savedDeckName);
              setCustomDecks((prev) => mergeCustomDeckNames(prev, storedDecks));
            }
            setLastFeedback(
              editorState.card ? 'Đã cập nhật thẻ từ vựng.' : 'Đã lưu thẻ mới vào sổ từ.',
            );
            setEditorState({ open: false });
            reload();
            onReviewed?.();
          }}
        />
      )}

      <Dialog open={createDeckOpen} onOpenChange={setCreateDeckOpen}>
        <DialogContent
          workspaceShell="learner"
          data-testid="create-deck-modal"
          className="w-full max-w-md sm:rounded-2xl"
        >
          <DialogHeader>
            <DialogTitle className="text-base font-semibold text-foreground">
              Tạo bộ thẻ mới
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Phân nhóm thẻ theo chủ đề riêng nhưng vẫn ôn chung lịch nhắc tự động.
            </DialogDescription>
          </DialogHeader>
          <form className="flex flex-col gap-3 pt-1" onSubmit={handleCreateDeckSubmit} noValidate>
            <div className="flex flex-col gap-1.5">
              <label
                htmlFor="create-deck-name-input"
                className="text-xs font-semibold text-foreground"
              >
                Tên bộ thẻ
              </label>
              <Input
                id="create-deck-name-input"
                type="text"
                maxLength={80}
                value={newDeckName}
                onChange={(event) => {
                  setNewDeckName(event.target.value);
                  if (newDeckError) setNewDeckError('');
                }}
                placeholder="Ví dụ: IELTS Speaking, Giao tiếp công sở…"
              />
              {newDeckError && (
                <p className="m-0 text-xs font-medium text-status-danger-fg" role="alert">
                  {newDeckError}
                </p>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={() => setCreateDeckOpen(false)}>
                Hủy
              </Button>
              <Button type="submit" data-testid="create-deck-submit-btn">
                Tạo bộ thẻ
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <GrammarGuideSheet
        guide={activeGrammarGuide?.guide ?? null}
        sourceTag={activeGrammarGuide?.sourceTag ?? null}
        open={Boolean(activeGrammarGuide)}
        onClose={() => setActiveGrammarGuide(null)}
        enrollmentId={enrollmentId}
        workspaceShell="learner"
        onSaved={handleGrammarCardSaved}
      />
    </Card>
  );
}
