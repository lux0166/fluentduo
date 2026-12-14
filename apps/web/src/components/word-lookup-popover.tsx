import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { IconAlertCircle, IconBookmark, IconCheck, IconVolume, IconX } from '@tabler/icons-react';
import type { Skill } from '@/assessment-data';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Skeleton } from '@/components/ui/skeleton';
import { errorMessage } from '@/copy';
import {
  extractSentenceAroundWord,
  lookupDictionaryWord,
  normalizeLookupTerm,
  saveWordToReviewDeck,
  speakWordWithAccent,
  tokenizeClickableText,
  type DictionaryEntry,
  type SpeechAccent,
} from '@/lib/dictionary-api';
import { cn } from '@/lib/utils';

export interface WordLookupCardProps {
  word: string;
  contextSentence?: string | null | undefined;
  enrollmentId?: string | null | undefined;
  skill?: Skill | undefined;
  sourceLabel?: string | undefined;
  onSaved?: ((cardId: string) => void) | undefined;
  onClose?: (() => void) | undefined;
  compact?: boolean;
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

const POS_LABELS: Readonly<Record<string, string>> = {
  noun: 'Danh từ',
  verb: 'Động từ',
  adj: 'Tính từ',
  adjective: 'Tính từ',
  adv: 'Trạng từ',
  adverb: 'Trạng từ',
  'phrasal verb': 'Cụm động từ',
  idiom: 'Thành ngữ',
  prep: 'Giới từ',
  preposition: 'Giới từ',
  conj: 'Liên từ',
};

function formatPosLabel(pos: string): string {
  const key = pos.trim().toLowerCase();
  if (!key || key === 'term') return '';
  return POS_LABELS[key] ?? pos;
}

export function WordLookupCard({
  word,
  contextSentence,
  enrollmentId,
  skill = 'reading',
  sourceLabel,
  onSaved,
  onClose,
  compact = false,
}: WordLookupCardProps) {
  const cleanWord = normalizeLookupTerm(word);
  const [entry, setEntry] = useState<DictionaryEntry | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedCardId, setSavedCardId] = useState<string | null>(null);
  const [saveError, setSaveError] = useState('');
  const [speakingAccent, setSpeakingAccent] = useState<SpeechAccent | null>(null);

  useEffect(() => {
    setSavedCardId(null);
    setSaveError('');
    setLoadError('');
    if (!cleanWord) {
      setEntry(null);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    void lookupDictionaryWord(cleanWord, controller.signal).then(
      (data) => {
        if (controller.signal.aborted) return;
        setEntry(data);
        setLoading(false);
      },
      (caught: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(errorMessage(caught));
        setLoading(false);
      },
    );
    return () => controller.abort();
  }, [cleanWord]);

  const ttsSupported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const trimmedContext = contextSentence?.trim() || '';

  function handleSpeak(accent: SpeechAccent) {
    const target = entry?.word || cleanWord;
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
    try {
      const created = await saveWordToReviewDeck({
        enrollmentId,
        entry,
        exampleSentence: trimmedContext || null,
        skill,
        sourceLabel,
      });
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
      <div className="flex flex-col gap-2.5" aria-busy="true" data-testid="word-lookup-loading">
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
      <div className="flex flex-col gap-2.5" data-testid="word-lookup-error">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <IconAlertCircle
              size={16}
              stroke={1.8}
              className="shrink-0 text-status-danger-fg"
              aria-hidden="true"
            />
            <span>Không tra được từ "{cleanWord || word}"</span>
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

  return (
    <div
      className="flex min-w-0 flex-col gap-3"
      data-testid="word-lookup-card"
      data-lookup-word={entry.normalized}
    >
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

      <p className="text-sm leading-relaxed font-medium text-foreground">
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

      {topCollocations.length > 0 && (
        <div className="flex flex-col gap-1.5 border-t border-border/70 pt-2.5">
          <span className="text-xs font-semibold text-muted-foreground">Cụm từ đi kèm</span>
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
        className="max-h-[min(78dvh,var(--radix-popover-content-available-height,78dvh))] w-[min(340px,calc(100vw-2rem))] overflow-y-auto overscroll-contain rounded-2xl border-border bg-popover p-4 shadow-lg"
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
