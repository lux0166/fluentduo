import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import {
  IconAlertCircle,
  IconArrowLeft,
  IconArrowRight,
  IconBookmark,
  IconCheck,
  IconLanguage,
  IconVolume,
  IconX,
} from '@tabler/icons-react';
import type { Skill } from '@/assessment-data';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/copy';
import {
  clampFloatingPopoverPosition,
  countEnglishWords,
  extractSentenceAroundWord,
  formatDictionaryPosLabel,
  isSelectionTranslatable,
  lookupDictionaryWord,
  normalizeLookupTerm,
  readCustomVocabDecks,
  recordRecentDictionaryLookup,
  saveCustomVocabDeck,
  saveSelectionToReviewDeck,
  saveWordToReviewDeck,
  speakWordWithAccent,
  tokenizeClickableText,
  translateSelection,
  type DictionaryEntry,
  type SelectionTranslationResult,
  type SpeechAccent,
} from '@/lib/dictionary-api';
import { cn } from '@/lib/utils';

const CREATE_NEW_DECK_VALUE = '__create_new_deck__';

export interface WordLookupCardProps {
  word: string;
  contextSentence?: string | null | undefined;
  enrollmentId?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  availableDecks?: readonly string[] | undefined;
  onWordNavigated?: ((nextWord: string) => void) | undefined;
  onSaved?: ((cardId: string) => void) | undefined;
  onClose?: (() => void) | undefined;
  compact?: boolean;
  scrollBody?: boolean;
}

export interface WordLookupPopoverProps {
  word: string;
  contextSentence?: string | null | undefined;
  enrollmentId?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  trigger: ReactNode;
  onSaved?: ((cardId: string) => void) | undefined;
  align?: 'start' | 'center' | 'end';
  workspaceShell?: '' | 'learner' | 'pre-enrollment' | 'teacher' | 'admin';
}

export interface ClickableTextWithLookupProps {
  text: string;
  enrollmentId?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  className?: string | undefined;
  highlightWords?: readonly string[] | undefined;
  onWordSaved?: ((word: string, cardId: string) => void) | undefined;
}

export interface SelectionTranslateWrapperProps {
  children: ReactNode;
  enabled?: boolean | undefined;
  enrollmentId?: string | null | undefined;
  sourceLabel?: string | undefined;
  skill?: Skill | undefined;
  className?: string | undefined;
  onSaved?: ((cardId: string) => void) | undefined;
}

function formatPosLabel(pos: string): string {
  return formatDictionaryPosLabel(pos);
}

function mergeDeckChoices(
  enrollmentId: string | null | undefined,
  extra?: readonly string[] | undefined,
): string[] {
  const stored = readCustomVocabDecks(enrollmentId);
  const out: string[] = [];
  const seen = new Set<string>();
  for (const name of [...(extra ?? []), ...stored]) {
    const clean = name.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

export function WordLookupCard({
  word,
  contextSentence,
  enrollmentId,
  skill = 'reading',
  sourceLabel,
  availableDecks,
  onWordNavigated,
  onSaved,
  onClose,
  compact = false,
  scrollBody = false,
}: WordLookupCardProps) {
  const initialCleanWord = normalizeLookupTerm(word);
  const [activeWord, setActiveWord] = useState(initialCleanWord);
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedCardId, setSavedCardId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [speakingAccent, setSpeakingAccent] = useState<SpeechAccent | null>(null);
  const [deckChoices, setDeckChoices] = useState<string[]>(() =>
    mergeDeckChoices(enrollmentId, availableDecks),
  );
  const [selectedDeck, setSelectedDeck] = useState('');
  const [newDeckDraft, setNewDeckDraft] = useState('');
  const deckSelectId = useId();

  useEffect(() => {
    setActiveWord(initialCleanWord);
  }, [initialCleanWord]);

  useEffect(() => {
    setDeckChoices(mergeDeckChoices(enrollmentId, availableDecks));
  }, [enrollmentId, availableDecks]);

  useEffect(() => {
    setSavedCardId(null);
    setSaveError('');
    setLoadError('');
    if (!activeWord) {
      setEntry(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void lookupDictionaryWord(activeWord, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setEntry(data);
        setLoading(false);
        recordRecentDictionaryLookup(data.word || activeWord);
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(errorMessage(caught));
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [activeWord]);

  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const trimmedContext = contextSentence?.trim() || '';
  const hasNavigatedAway =
    Boolean(initialCleanWord) && activeWord.toLowerCase() !== initialCleanWord.toLowerCase();

  function navigateToWord(nextRaw: string) {
    const cleanNext = normalizeLookupTerm(nextRaw);
    if (!cleanNext) return;
    setActiveWord(cleanNext);
    onWordNavigated?.(cleanNext);
  }

  function handleSpeak(accent: SpeechAccent) {
    const target = entry?.word || activeWord;
    if (!target) return;
    setSpeakingAccent(accent);
    speakWordWithAccent(target, accent);
    window.setTimeout(() => {
      setSpeakingAccent((current) => (current === accent ? null : current));
    }, 900);
  }

  async function handleSave() {
    if (!enrollmentId || !entry || saving || savedCardId) return;
    setSaving(true);
    setSaveError('');
    const resolvedDeck =
      selectedDeck === CREATE_NEW_DECK_VALUE ? newDeckDraft.trim().slice(0, 80) : selectedDeck;
    try {
      const created = await saveWordToReviewDeck({
        enrollmentId,
        entry,
        exampleSentence: trimmedContext || null,
        skill,
        sourceLabel,
        ...(resolvedDeck ? { deckName: resolvedDeck } : {}),
      });
      if (resolvedDeck) {
        const nextDecks = saveCustomVocabDeck(enrollmentId, resolvedDeck);
        setDeckChoices(mergeDeckChoices(enrollmentId, [...nextDecks, ...(availableDecks ?? [])]));
        setSelectedDeck(resolvedDeck);
        setNewDeckDraft('');
      }
      setSavedCardId(created.card.id);
      onSaved?.(created.card.id);
    } catch (caught) {
      setSaveError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return (
      <div
        className={cn('flex flex-col gap-2.5', scrollBody && 'p-4')}
        aria-busy="true"
        data-testid="word-lookup-loading"
      >
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-5 w-28" />
          <Skeleton className="h-5 w-16" />
        </div>
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-4/5" />
        <Skeleton className="h-11 w-full rounded-xl" />
      </div>
    );
  }

  if (loadError || !entry) {
    return (
      <div
        className={cn('flex flex-col gap-2.5', scrollBody && 'p-4')}
        data-testid="word-lookup-error"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <IconAlertCircle
              size={16}
              stroke={1.8}
              className="shrink-0 text-status-danger-fg"
              aria-hidden="true"
            />
            <span>Không tra được từ "{activeWord || word}"</span>
          </div>
          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11 shrink-0 rounded-full"
              aria-label="Đóng khung tra từ"
              onClick={onClose}
            >
              <IconX stroke={1.8} aria-hidden="true" />
            </Button>
          )}
        </div>
        {loadError && <p className="text-xs text-muted-foreground">{loadError}</p>}
      </div>
    );
  }

  const posLabel = formatPosLabel(entry.pos);
  const extraMeanings = entry.meanings.slice(0, compact ? 1 : 2);
  const topCollocations = entry.collocations.slice(0, compact ? 2 : 3);
  const confusablePair = entry.confusable_pair ?? null;
  const relatedWords = entry.word_family
    .filter((item) => item.trim() && item.trim().toLowerCase() !== entry.normalized.toLowerCase())
    .slice(0, 6);

  return (
    <div
      className={cn(
        'flex min-w-0 flex-col',
        scrollBody ? 'min-h-0 flex-1 overflow-hidden' : 'gap-3',
      )}
      data-testid="word-lookup-card"
      data-lookup-word={entry.normalized}
    >
      <div
        className={cn(
          'flex min-w-0 flex-col gap-3',
          scrollBody && 'min-h-0 flex-1 overflow-y-auto overscroll-contain p-4',
        )}
        data-testid={scrollBody ? 'word-lookup-scroll-body' : undefined}
      >
        {hasNavigatedAway && (
          <div className="flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 h-8 px-2 text-xs text-muted-foreground"
              onClick={() => navigateToWord(initialCleanWord)}
            >
              <IconArrowLeft data-icon="inline-start" stroke={1.8} aria-hidden="true" />
              <span>Quay lại "{initialCleanWord}"</span>
            </Button>
          </div>
        )}

        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-semibold tracking-tight text-foreground">
                {entry.word}
              </span>
              {posLabel && (
                <Badge variant="secondary" className="text-[11px]">
                  {posLabel}
                </Badge>
              )}
            </div>
            {entry.ipa && (
              <span className="font-mono text-xs text-muted-foreground">{entry.ipa}</span>
            )}
          </div>

          {onClose && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="-mt-1 -mr-1 min-h-11 min-w-11 shrink-0 rounded-full"
              aria-label="Đóng khung tra từ"
              onClick={onClose}
            >
              <IconX stroke={1.8} aria-hidden="true" />
            </Button>
          )}
        </div>

        {ttsSupported && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant={speakingAccent === 'US' ? 'default' : 'outline'}
              size="sm"
              className="min-h-11 rounded-full px-3 text-xs font-semibold"
              aria-label={`Nghe phát âm Anh Mỹ cho ${entry.word}`}
              onClick={() => handleSpeak('US')}
            >
              <IconVolume data-icon="inline-start" stroke={1.8} aria-hidden="true" />
              <span>Nghe US</span>
            </Button>
            <Button
              type="button"
              variant={speakingAccent === 'UK' ? 'default' : 'outline'}
              size="sm"
              className="min-h-11 rounded-full px-3 text-xs font-semibold"
              aria-label={`Nghe phát âm Anh Anh cho ${entry.word}`}
              onClick={() => handleSpeak('UK')}
            >
              <IconVolume data-icon="inline-start" stroke={1.8} aria-hidden="true" />
              <span>Nghe UK</span>
            </Button>
          </div>
        )}

        <p className="m-0 text-sm leading-relaxed font-medium text-foreground">
          {entry.primary_meaning_vi}
        </p>

        {extraMeanings.length > 0 && (
          <div className="flex flex-col gap-2 border-t border-border/70 pt-2.5">
            {extraMeanings.map((meaning, idx) => (
              <div key={`${meaning.pos}-${idx}`} className="flex flex-col gap-0.5 text-xs">
                <span className="font-medium text-foreground">{meaning.definition_vi}</span>
                {meaning.example_en && (
                  <span className="italic text-muted-foreground">“{meaning.example_en}”</span>
                )}
                {meaning.example_vi && (
                  <span className="text-muted-foreground">{meaning.example_vi}</span>
                )}
              </div>
            ))}
          </div>
        )}

        {confusablePair && (
          <div
            className="flex flex-col gap-1.5 rounded-xl border border-[color:var(--learner-accent-border)] bg-learner-accent-soft/60 px-3 py-2.5 text-xs"
            data-testid="word-lookup-confusable"
          >
            <span className="font-semibold text-[color:var(--learner-accent-ink)]">
              Cách dùng · Dễ nhầm
            </span>
            <p className="m-0 leading-relaxed text-foreground">{confusablePair.distinction_vi}</p>
            <div className="pt-0.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="word-lookup-confusable-jump"
                className="h-9 rounded-full bg-card px-3 text-xs font-semibold"
                onClick={() => navigateToWord(confusablePair.other_word)}
              >
                <span>So sánh với "{confusablePair.other_word}"</span>
                <IconArrowRight data-icon="inline-end" stroke={1.8} aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}

        {topCollocations.length > 0 && (
          <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2.5">
            <span className="text-xs font-semibold text-muted-foreground">Cụm từ thường gặp</span>
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs">
              {topCollocations.map((col) => (
                <li key={col.phrase} className="flex flex-wrap items-baseline gap-1.5">
                  <span className="font-semibold text-foreground">{col.phrase}</span>
                  <span className="text-muted-foreground">({col.meaning_vi})</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {relatedWords.length > 0 && (
          <div
            className="flex flex-col gap-1.5 border-t border-border/70 pt-2.5"
            data-testid="word-lookup-family"
          >
            <span className="text-xs font-semibold text-muted-foreground">Từ liên quan</span>
            <div className="flex flex-wrap gap-1.5">
              {relatedWords.map((related) => (
                <button
                  key={related}
                  type="button"
                  data-testid="word-lookup-family-chip"
                  onClick={() => navigateToWord(related)}
                  className="inline-flex min-h-8 cursor-pointer items-center rounded-full border border-border bg-muted/40 px-2.5 text-xs font-medium text-foreground transition-colors hover:border-[color:var(--learner-accent-border)] hover:bg-learner-accent-soft hover:text-[color:var(--learner-accent-ink)] focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {related}
                </button>
              ))}
            </div>
          </div>
        )}

        {entry.vietnamese_pitfall && (
          <div className="flex flex-col gap-1 rounded-xl border border-status-warning-border bg-status-warning-bg/70 px-3 py-2 text-xs text-status-warning-fg">
            <span className="font-semibold">Lưu ý cho người Việt</span>
            <p className="m-0 leading-relaxed text-foreground">{entry.vietnamese_pitfall}</p>
          </div>
        )}

        {trimmedContext && (
          <div className="flex flex-col gap-1 rounded-xl border border-border/70 bg-muted/40 px-3 py-2 text-xs">
            <span className="font-semibold text-muted-foreground">Câu ngữ cảnh sẽ lưu</span>
            <p className="m-0 line-clamp-3 leading-relaxed text-foreground">“{trimmedContext}”</p>
          </div>
        )}

        {enrollmentId && !savedCardId && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor={deckSelectId} className="text-xs font-medium text-muted-foreground">
              Bộ thẻ (tùy chọn)
            </label>
            <NativeSelect
              id={deckSelectId}
              value={selectedDeck}
              disabled={saving}
              onChange={(event) => setSelectedDeck(event.target.value)}
              className="min-h-10 text-xs"
              data-testid="word-lookup-deck-select"
            >
              <option value="">Sổ tay chung</option>
              {deckChoices.map((deck) => (
                <option key={deck} value={deck}>
                  {deck}
                </option>
              ))}
              <option value={CREATE_NEW_DECK_VALUE}>Tạo bộ thẻ mới…</option>
            </NativeSelect>
            {selectedDeck === CREATE_NEW_DECK_VALUE && (
              <Input
                type="text"
                maxLength={80}
                value={newDeckDraft}
                disabled={saving}
                onChange={(event) => setNewDeckDraft(event.target.value)}
                placeholder="Tên bộ thẻ mới (vd: IELTS Speaking)"
                aria-label="Tên bộ thẻ mới"
                className="min-h-10 text-xs"
              />
            )}
          </div>
        )}
      </div>

      <div
        className={cn(
          'flex flex-col gap-2 border-t border-border/70',
          scrollBody ? 'shrink-0 bg-popover px-4 py-3' : 'pt-3',
        )}
        data-testid="word-lookup-footer"
      >
        {saveError && (
          <p className="m-0 text-xs font-medium text-status-danger-fg" role="alert">
            {saveError}
          </p>
        )}

        {enrollmentId ? (
          <Button
            type="button"
            variant={savedCardId ? 'outline' : 'default'}
            disabled={saving || Boolean(savedCardId)}
            onClick={() => {
              void handleSave();
            }}
            data-testid="word-lookup-save-btn"
            className="min-h-11 w-full rounded-xl text-xs font-semibold"
          >
            {savedCardId ? (
              <>
                <IconCheck data-icon="inline-start" stroke={2} aria-hidden="true" />
                <span>Đã lưu vào sổ từ</span>
              </>
            ) : (
              <>
                <IconBookmark data-icon="inline-start" stroke={1.8} aria-hidden="true" />
                <span>{saving ? 'Đang lưu…' : 'Lưu vào sổ từ'}</span>
              </>
            )}
          </Button>
        ) : (
          <p className="m-0 text-xs text-muted-foreground">
            Chọn hồ sơ học đang hoạt động để lưu từ vào sổ tay ôn tập.
          </p>
        )}
      </div>
    </div>
  );
}

export function WordLookupPopover({
  word,
  contextSentence,
  enrollmentId,
  skill = 'reading',
  sourceLabel,
  open,
  onOpenChange,
  trigger,
  onSaved,
  align = 'start',
  workspaceShell = 'learner',
}: WordLookupPopoverProps) {
  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent
        align={align}
        collisionPadding={16}
        workspaceShell={workspaceShell}
        className="flex max-h-[min(78dvh,var(--radix-popover-content-available-height,78dvh))] w-[min(350px,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border-border bg-popover p-0 shadow-lg"
        data-testid="word-lookup-popover"
      >
        {open && (
          <WordLookupCard
            word={word}
            contextSentence={contextSentence}
            enrollmentId={enrollmentId}
            skill={skill}
            sourceLabel={sourceLabel}
            onSaved={onSaved}
            onClose={() => onOpenChange(false)}
            scrollBody
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export function ClickableTextWithLookup({
  text,
  enrollmentId,
  skill = 'reading',
  sourceLabel,
  className,
  highlightWords,
  onWordSaved,
}: ClickableTextWithLookupProps) {
  const [activeTokenIndex, setActiveTokenIndex] = useState<number | null>(null);
  const tokens = useMemo(() => tokenizeClickableText(text), [text]);

  const highlightSet = useMemo(() => {
    const next = new Set<string>();
    if (!highlightWords) return next;
    for (const raw of highlightWords) {
      const normalized = normalizeLookupTerm(raw).toLowerCase();
      if (!normalized) continue;
      next.add(normalized);
      for (const piece of normalized.split(/\s+/)) {
        if (piece.length >= 3) next.add(piece);
      }
    }
    return next;
  }, [highlightWords]);

  useEffect(() => {
    setActiveTokenIndex(null);
  }, [text]);

  return (
    <span className={cn('inline', className)} data-testid="clickable-text-with-lookup">
      {tokens.map((token, idx) => {
        if (token.type !== 'word') {
          return <span key={`t-${idx}`}>{token.value}</span>;
        }

        const isHighlighted = Boolean(token.normalized && highlightSet.has(token.normalized));
        const isActive = activeTokenIndex === idx;
        const wordSpan = (
          <span
            role="button"
            tabIndex={0}
            aria-haspopup="dialog"
            aria-expanded={isActive}
            aria-label={`Tra từ ${token.value}`}
            data-lookup-token={token.normalized}
            onClick={(event) => {
              const selected =
                typeof window !== 'undefined'
                  ? (window.getSelection()?.toString().trim() ?? '')
                  : '';
              if (selected.length > 0 && /\s/.test(selected)) {
                return;
              }
              event.stopPropagation();
              setActiveTokenIndex((current) => (current === idx ? null : idx));
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                setActiveTokenIndex((current) => (current === idx ? null : idx));
              }
            }}
            className={cn(
              'cursor-pointer rounded-xs transition-colors focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-1',
              isHighlighted
                ? 'bg-learner-accent-soft px-0.5 font-medium text-[color:var(--learner-accent-ink)] underline decoration-primary/60 underline-offset-2 hover:bg-learner-teal-soft'
                : 'hover:bg-learner-accent-soft hover:text-[color:var(--learner-accent-ink)] hover:underline hover:decoration-dotted hover:underline-offset-2',
              isActive &&
                'bg-learner-accent-soft text-[color:var(--learner-accent-ink)] underline decoration-primary underline-offset-2',
            )}
          >
            {token.value}
          </span>
        );

        if (!isActive) {
          return <span key={`w-${idx}`}>{wordSpan}</span>;
        }

        const sentence = extractSentenceAroundWord(text, token.start, token.value.length);
        return (
          <WordLookupPopover
            key={`w-${idx}`}
            word={token.value}
            contextSentence={sentence}
            enrollmentId={enrollmentId}
            skill={skill}
            sourceLabel={sourceLabel}
            open={true}
            onOpenChange={(nextOpen) => {
              if (!nextOpen) setActiveTokenIndex(null);
            }}
            onSaved={(cardId) => onWordSaved?.(token.value, cardId)}
            trigger={wordSpan}
          />
        );
      })}
    </span>
  );
}

interface PendingSelectionState {
  text: string;
  wordCount: number;
  contextSentence: string;
  anchorRect: { top: number; bottom: number; left: number; right: number };
  expanded: boolean;
}

export function SelectionTranslateWrapper({
  children,
  enabled = true,
  enrollmentId,
  sourceLabel,
  skill = 'reading',
  className,
  onSaved,
}: SelectionTranslateWrapperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const floatingRef = useRef<HTMLDivElement | null>(null);
  const [selectionState, setSelectionState] = useState<PendingSelectionState | null>(null);
  const [translation, setTranslation] = useState<SelectionTranslationResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedCardId, setSavedCardId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [deckChoices, setDeckChoices] = useState<string[]>(() => mergeDeckChoices(enrollmentId));
  const [selectedDeck, setSelectedDeck] = useState('');
  const [newDeckDraft, setNewDeckDraft] = useState('');
  const deckSelectId = useId();

  useEffect(() => {
    setDeckChoices(mergeDeckChoices(enrollmentId));
  }, [enrollmentId]);

  const dismiss = useCallback(() => {
    setSelectionState(null);
    setTranslation(null);
    setLoading(false);
    setLoadError('');
    setSavedCardId(null);
    setSaveError('');
  }, []);

  useEffect(() => {
    if (!enabled) {
      dismiss();
    }
  }, [enabled, dismiss]);

  useEffect(() => {
    if (!selectionState) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        dismiss();
      }
    }
    function handlePointerDown(event: MouseEvent) {
      const target = event.target as Node | null;
      if (floatingRef.current && target && floatingRef.current.contains(target)) {
        return;
      }
      if (
        !selectionState?.expanded &&
        containerRef.current &&
        target &&
        containerRef.current.contains(target)
      ) {
        return;
      }
      dismiss();
    }
    function handleScroll() {
      setSelectionState((prev) => (prev?.expanded ? prev : null));
    }
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [selectionState, dismiss]);

  useEffect(() => {
    if (!selectionState || !selectionState.expanded) return;
    const controller = new AbortController();
    setLoading(true);
    setLoadError('');
    setSavedCardId(null);
    setSaveError('');

    void translateSelection(
      selectionState.text,
      selectionState.contextSentence,
      controller.signal,
    ).then(
      (res) => {
        if (controller.signal.aborted) return;
        setTranslation(res);
        setLoading(false);
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(errorMessage(caught));
        setLoading(false);
      },
    );

    return () => controller.abort();
  }, [selectionState?.expanded, selectionState?.text, selectionState?.contextSentence]);

  function inspectSelection() {
    if (!enabled || typeof window === 'undefined' || !containerRef.current) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      dismiss();
      return;
    }

    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer;
    if (!containerRef.current.contains(common)) {
      return;
    }

    const anchorEl =
      common.nodeType === Node.ELEMENT_NODE
        ? (common as HTMLElement)
        : (common.parentElement ?? null);
    if (
      anchorEl?.isContentEditable ||
      anchorEl?.closest(
        'input, textarea, select, [contenteditable], [data-testid="word-lookup-popover"], [data-testid="selection-translate-popover"]',
      )
    ) {
      return;
    }

    const rawText = sel.toString().replace(/\s+/g, ' ').trim();
    if (!isSelectionTranslatable(rawText)) {
      dismiss();
      return;
    }

    const rect = range.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const blockText =
      anchorEl
        ?.closest('p, li, blockquote, article, div')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim() ?? rawText;
    const matchIdx = blockText.indexOf(rawText);
    const contextSentence =
      matchIdx >= 0
        ? extractSentenceAroundWord(blockText, matchIdx, rawText.length)
        : rawText.slice(0, 500);

    setDeckChoices(mergeDeckChoices(enrollmentId));
    setTranslation(null);
    setSavedCardId(null);
    setSaveError('');
    setLoadError('');
    setSelectionState({
      text: rawText.slice(0, 500),
      wordCount: countEnglishWords(rawText),
      contextSentence,
      anchorRect: {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
      },
      expanded: false,
    });
  }

  async function handleSaveSelection() {
    if (!enrollmentId || !translation || saving || savedCardId) return;
    setSaving(true);
    setSaveError('');
    const resolvedDeck =
      selectedDeck === CREATE_NEW_DECK_VALUE ? newDeckDraft.trim().slice(0, 80) : selectedDeck;
    try {
      const created = await saveSelectionToReviewDeck({
        enrollmentId,
        translation,
        contextSentence: selectionState?.contextSentence || translation.source_text,
        skill,
        sourceLabel,
        ...(resolvedDeck ? { deckName: resolvedDeck } : {}),
      });
      if (resolvedDeck) {
        const nextDecks = saveCustomVocabDeck(enrollmentId, resolvedDeck);
        setDeckChoices(mergeDeckChoices(enrollmentId, nextDecks));
        setSelectedDeck(resolvedDeck);
        setNewDeckDraft('');
      }
      setSavedCardId(created.card.id);
      onSaved?.(created.card.id);
    } catch (caught) {
      setSaveError(errorMessage(caught));
    } finally {
      setSaving(false);
    }
  }

  if (!enabled) {
    return className ? <div className={className}>{children}</div> : <>{children}</>;
  }

  const viewportWidth = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const viewportHeight = typeof window !== 'undefined' ? window.innerHeight : 800;
  const popoverPosition = selectionState
    ? clampFloatingPopoverPosition(
        selectionState.anchorRect,
        viewportWidth,
        viewportHeight,
        selectionState.expanded ? 360 : 230,
        selectionState.expanded ? 360 : 52,
      )
    : null;

  return (
    <>
      <div
        ref={containerRef}
        className={className}
        data-selection-translate="enabled"
        onMouseUp={(event) => {
          const target = event.target as Node | null;
          if (floatingRef.current && target && floatingRef.current.contains(target)) {
            return;
          }
          window.setTimeout(inspectSelection, 0);
        }}
        onKeyUp={(event) => {
          const target = event.target as Node | null;
          if (floatingRef.current && target && floatingRef.current.contains(target)) {
            return;
          }
          if (event.shiftKey || event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
            window.setTimeout(inspectSelection, 0);
          }
        }}
      >
        {children}
      </div>

      {selectionState &&
        popoverPosition &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-workspace-shell="learner"
            onMouseUp={(event) => event.stopPropagation()}
            onKeyUp={(event) => event.stopPropagation()}
          >
            <div
              ref={floatingRef}
              style={{
                position: 'fixed',
                top: `${popoverPosition.top}px`,
                left: `${popoverPosition.left}px`,
                zIndex: 60,
              }}
            >
              {!selectionState.expanded ? (
                <div
                  className="flex items-center gap-1 rounded-full border border-border bg-popover p-1 shadow-lg"
                  data-testid="selection-translate-trigger"
                >
                  <Button
                    type="button"
                    size="sm"
                    className="h-9 rounded-full px-3 text-xs font-semibold"
                    onClick={() =>
                      setSelectionState((prev) => (prev ? { ...prev, expanded: true } : null))
                    }
                  >
                    <IconLanguage data-icon="inline-start" stroke={1.8} aria-hidden="true" />
                    <span>Dịch đoạn chọn ({selectionState.wordCount} từ)</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-9 rounded-full"
                    aria-label="Đóng nút dịch đoạn"
                    onClick={dismiss}
                  >
                    <IconX stroke={1.8} aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <div
                  role="dialog"
                  aria-label="Dịch đoạn tiếng Anh đã chọn"
                  data-testid="selection-translate-popover"
                  style={{
                    maxHeight: `min(75dvh, calc(100dvh - ${Math.max(12, popoverPosition.top) + 16}px))`,
                  }}
                  className="flex w-[min(360px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-border bg-popover p-0 shadow-lg"
                >
                  <div
                    className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain p-4"
                    data-testid="selection-translate-scroll-body"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                        <IconLanguage
                          size={16}
                          stroke={1.8}
                          className="shrink-0 text-primary"
                          aria-hidden="true"
                        />
                        <span>Dịch đoạn đã chọn</span>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="-mt-1 -mr-1 min-h-11 min-w-11 shrink-0 rounded-full"
                        aria-label="Đóng khung dịch đoạn"
                        onClick={dismiss}
                      >
                        <IconX stroke={1.8} aria-hidden="true" />
                      </Button>
                    </div>

                    <p className="m-0 line-clamp-3 rounded-xl border border-border/70 bg-muted/35 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                      “{selectionState.text}”
                    </p>

                    {loading ? (
                      <div
                        className="flex flex-col gap-2"
                        aria-busy="true"
                        data-testid="selection-translate-loading"
                      >
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-5/6" />
                        <Skeleton className="h-10 w-full rounded-xl" />
                      </div>
                    ) : loadError ? (
                      <p className="m-0 text-xs text-status-danger-fg" role="alert">
                        {loadError}
                      </p>
                    ) : translation ? (
                      <>
                        <div className="flex flex-col gap-1">
                          <span className="text-xs font-semibold text-muted-foreground">
                            Bản dịch tiếng Việt
                          </span>
                          <p
                            className="m-0 text-sm leading-relaxed font-medium text-foreground"
                            data-testid="selection-translate-vi"
                          >
                            {translation.translated_vi}
                          </p>
                        </div>

                        {translation.key_phrases.length > 0 && (
                          <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2.5">
                            <span className="text-xs font-semibold text-muted-foreground">
                              Cụm từ nổi bật
                            </span>
                            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-xs">
                              {translation.key_phrases.map((kp) => (
                                <li
                                  key={kp.phrase}
                                  className="flex flex-wrap items-baseline gap-1.5"
                                >
                                  <span className="font-semibold text-foreground">{kp.phrase}</span>
                                  <span className="text-muted-foreground">({kp.meaning_vi})</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {translation.grammar_note_vi && (
                          <div className="flex flex-col gap-1 rounded-xl border border-[color:var(--learner-accent-border)] bg-learner-accent-soft/60 px-3 py-2 text-xs">
                            <span className="font-semibold text-[color:var(--learner-accent-ink)]">
                              Ghi chú ngữ pháp
                            </span>
                            <p className="m-0 leading-relaxed text-foreground">
                              {translation.grammar_note_vi}
                            </p>
                          </div>
                        )}

                        {enrollmentId && !savedCardId && (
                          <div className="flex flex-col gap-1.5">
                            <label
                              htmlFor={deckSelectId}
                              className="text-xs font-medium text-muted-foreground"
                            >
                              Bộ thẻ (tùy chọn)
                            </label>
                            <NativeSelect
                              id={deckSelectId}
                              value={selectedDeck}
                              disabled={saving}
                              onChange={(event) => setSelectedDeck(event.target.value)}
                              className="min-h-10 text-xs"
                            >
                              <option value="">Sổ tay chung</option>
                              {deckChoices.map((deck) => (
                                <option key={deck} value={deck}>
                                  {deck}
                                </option>
                              ))}
                              <option value={CREATE_NEW_DECK_VALUE}>Tạo bộ thẻ mới…</option>
                            </NativeSelect>
                            {selectedDeck === CREATE_NEW_DECK_VALUE && (
                              <Input
                                type="text"
                                maxLength={80}
                                value={newDeckDraft}
                                disabled={saving}
                                onChange={(event) => setNewDeckDraft(event.target.value)}
                                placeholder="Tên bộ thẻ mới"
                                aria-label="Tên bộ thẻ mới"
                                className="min-h-10 text-xs"
                              />
                            )}
                          </div>
                        )}
                      </>
                    ) : null}
                  </div>

                  {!loading && !loadError && translation && (
                    <div
                      className="flex shrink-0 flex-col gap-2 border-t border-border/70 bg-popover px-4 py-3"
                      data-testid="selection-translate-footer"
                    >
                      {saveError && (
                        <p className="m-0 text-xs font-medium text-status-danger-fg" role="alert">
                          {saveError}
                        </p>
                      )}

                      {enrollmentId ? (
                        <Button
                          type="button"
                          variant={savedCardId ? 'outline' : 'default'}
                          disabled={saving || Boolean(savedCardId)}
                          onClick={() => {
                            void handleSaveSelection();
                          }}
                          data-testid="selection-translate-save-btn"
                          className="min-h-11 w-full rounded-xl text-xs font-semibold"
                        >
                          {savedCardId ? (
                            <>
                              <IconCheck data-icon="inline-start" stroke={2} aria-hidden="true" />
                              <span>Đã lưu vào Sổ tay</span>
                            </>
                          ) : (
                            <>
                              <IconBookmark
                                data-icon="inline-start"
                                stroke={1.8}
                                aria-hidden="true"
                              />
                              <span>{saving ? 'Đang lưu…' : 'Lưu vào Sổ tay'}</span>
                            </>
                          )}
                        </Button>
                      ) : (
                        <p className="m-0 text-xs text-muted-foreground">
                          Chọn hồ sơ học đang hoạt động để lưu vào Sổ tay.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
