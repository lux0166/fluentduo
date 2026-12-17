import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import {
  IconAlertTriangle,
  IconArrowRight,
  IconBook2,
  IconCalendarEvent,
  IconCards,
  IconCommand,
  IconSearch,
} from '@tabler/icons-react';
import { request, type Assignment, type Lesson, type Output } from '@/api';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { WordLookupCard } from '@/components/word-lookup-popover';
import {
  isEnglishLookupQuery,
  normalizeLookupTerm,
  QUICK_CONFUSABLE_PAIRS,
  readRecentDictionaryLookups,
} from '@/lib/dictionary-api';
import { cn } from '@/lib/utils';
import { allPendingAssignments } from '@/today-tasks';
import { buildCommandAttentionItems, type CommandAttentionItem } from './learner-command-utils';
import { isLearnerFocusPath, resolveSafeDashboardReturnTo } from './learner-shell-nav';

export interface CommandDestination {
  label: string;
  tag: string;
  to: string;
  keywords?: string | undefined;
}

function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function appendEnrollmentQuery(target: string, enrollmentId: string | null): string {
  if (!enrollmentId) return target;
  return target + (target.includes('?') ? '&' : '?') + 'ho-so=' + encodeURIComponent(enrollmentId);
}

const ATTENTION_TONE_CLASSES: Record<CommandAttentionItem['tone'], string> = {
  danger: 'border-status-danger-border bg-status-danger-bg/65 text-foreground',
  warning: 'border-status-warning-border bg-status-warning-bg/65 text-foreground',
  info: 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft/65 text-foreground',
};

const ATTENTION_BADGE_CLASSES: Record<CommandAttentionItem['tone'], string> = {
  danger: 'border-status-danger-border bg-status-danger-bg text-status-danger-fg',
  warning: 'border-status-warning-border bg-status-warning-bg text-status-warning-fg',
  info: 'border-[color:var(--learner-accent-border)] bg-learner-accent-soft text-[color:var(--learner-accent-ink)]',
};

function AttentionIcon({ kind }: { kind: CommandAttentionItem['kind'] }) {
  if (kind === 'due_fsrs') {
    return (
      <IconCards
        size={16}
        stroke={1.75}
        className="shrink-0 text-status-warning-fg"
        aria-hidden="true"
      />
    );
  }
  if (kind === 'upcoming_lesson') {
    return (
      <IconCalendarEvent
        size={16}
        stroke={1.75}
        className="shrink-0 text-primary"
        aria-hidden="true"
      />
    );
  }
  return (
    <IconAlertTriangle
      size={16}
      stroke={1.75}
      className="shrink-0 text-status-danger-fg"
      aria-hidden="true"
    />
  );
}

export function LearnerCommandPalette({
  open,
  onOpenChange,
  enrollmentId,
  destinations,
  query,
  onQueryChange,
  returnFocusTo,
}: {
  open: boolean;
  onOpenChange: (next: boolean) => void;
  enrollmentId: string | null;
  destinations: ReadonlyArray<CommandDestination>;
  query: string;
  onQueryChange: (next: string) => void;
  returnFocusTo?: HTMLElement | null;
}) {
  const location = useLocation();
  const commandReturnTo = isLearnerFocusPath(location.pathname)
    ? resolveSafeDashboardReturnTo(location.state)
    : `${location.pathname}${location.search}`;
  const inputRef = useRef<HTMLInputElement>(null);
  const [attentionItems, setAttentionItems] = useState<CommandAttentionItem[]>([]);
  const [attentionLoaded, setAttentionLoaded] = useState(false);
  const [resolvedEnrollmentId, setResolvedEnrollmentId] = useState<string | null>(enrollmentId);
  const [activeLookupWord, setActiveLookupWord] = useState<string | null>(null);
  const [recentLookups, setRecentLookups] = useState<string[]>([]);

  useEffect(() => {
    setResolvedEnrollmentId(enrollmentId);
  }, [enrollmentId]);

  useEffect(() => {
    if (!open) {
      setActiveLookupWord(null);
      return;
    }
    setRecentLookups(readRecentDictionaryLookups());
    const ac = new AbortController();
    let active = true;

    async function loadAttention() {
      let targetEnrollment = enrollmentId;
      if (!targetEnrollment) {
        try {
          const enrollments = await request<Output<'/api/v1/enrollments'>>('/enrollments?limit=1', {
            signal: ac.signal,
          });
          targetEnrollment = enrollments.items[0]?.id ?? null;
        } catch {
          if (ac.signal.aborted) return;
        }
      }

      if (active) {
        setResolvedEnrollmentId(targetEnrollment);
      }

      if (!targetEnrollment) {
        if (active) {
          setAttentionItems([]);
          setAttentionLoaded(true);
        }
        return;
      }

      const encodedId = encodeURIComponent(targetEnrollment);
      const now = new Date();
      const windowEnd = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

      const [recsRes, assignmentsRes, lessonsRes] = await Promise.allSettled([
        request<Output<'/api/v1/ai-practice/recommendations'>>(
          `/ai-practice/recommendations?enrollment_id=${encodedId}`,
          { signal: ac.signal },
        ),
        request<Output<'/api/v1/assignments'>>(`/assignments?enrollment_id=${encodedId}&limit=50`, {
          signal: ac.signal,
        }),
        request<Output<'/api/v1/lessons'>>(
          `/lessons?from=${encodeURIComponent(now.toISOString())}&to=${encodeURIComponent(windowEnd.toISOString())}&status=scheduled&limit=20`,
          { signal: ac.signal },
        ),
      ]);

      if (ac.signal.aborted || !active) return;

      const dueReviewCount =
        recsRes.status === 'fulfilled' && typeof recsRes.value.due_review_count === 'number'
          ? recsRes.value.due_review_count
          : 0;

      const assignments: Assignment[] =
        assignmentsRes.status === 'fulfilled' ? assignmentsRes.value.items : [];
      const pending = allPendingAssignments(assignments);
      const nowMs = Date.now();
      const overdueTasks = pending.filter((row) => Date.parse(row.action_due_at) <= nowMs).length;

      const lessons: Lesson[] = lessonsRes.status === 'fulfilled' ? lessonsRes.value.items : [];
      const nextLesson = lessons
        .filter(
          (lesson) =>
            lesson.enrollment_id === targetEnrollment && Date.parse(lesson.ends_at) > nowMs,
        )
        .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))[0];

      setAttentionItems(
        buildCommandAttentionItems({
          enrollmentId: targetEnrollment,
          overdueTasks,
          pendingTasks: pending.length,
          dueReviewCount,
          nextLessonAt: nextLesson?.starts_at ?? null,
          nextLessonId: nextLesson?.id ?? null,
        }),
      );
      setAttentionLoaded(true);
    }

    void loadAttention();
    return () => {
      active = false;
      ac.abort();
    };
  }, [open, enrollmentId]);

  const qLower = query.trim().toLowerCase();
  const qFolded = normalizeSearchText(qLower);
  const lookupCandidate = isEnglishLookupQuery(query) ? normalizeLookupTerm(query) : '';
  const effectiveEnrollmentId = enrollmentId ?? resolvedEnrollmentId;

  useEffect(() => {
    if (
      activeLookupWord &&
      (!lookupCandidate || activeLookupWord.toLowerCase() !== lookupCandidate.toLowerCase())
    ) {
      setActiveLookupWord(null);
    }
  }, [activeLookupWord, lookupCandidate]);

  const matchesQuery = (text: string | undefined) => {
    if (!text) return false;
    return text.toLowerCase().includes(qLower) || normalizeSearchText(text).includes(qFolded);
  };
  const filteredDestinations = destinations.filter(
    (item) =>
      !qLower || matchesQuery(item.label) || matchesQuery(item.tag) || matchesQuery(item.keywords),
  );
  const filteredAttention = attentionItems.filter(
    (item) =>
      !qLower ||
      matchesQuery(item.title) ||
      matchesQuery(item.subtitle) ||
      matchesQuery(item.badge),
  );
  const matchingConfusablePairs = !qLower
    ? QUICK_CONFUSABLE_PAIRS
    : QUICK_CONFUSABLE_PAIRS.filter(
        (pair) =>
          pair.primary.includes(qLower) ||
          pair.other.includes(qLower) ||
          pair.label.toLowerCase().includes(qLower),
      );
  const matchingRecentLookups = !qLower
    ? recentLookups
    : recentLookups.filter((word) => word.toLowerCase().includes(qLower));

  function openDictionaryLookup(term: string) {
    const clean = normalizeLookupTerm(term);
    if (!clean) return;
    onQueryChange(clean);
    setActiveLookupWord(clean);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        workspaceShell="learner"
        data-testid="learner-command-palette"
        className="w-full max-w-[600px] overflow-hidden p-0 sm:rounded-2xl"
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          inputRef.current?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusTo && returnFocusTo.isConnected) {
            event.preventDefault();
            returnFocusTo.focus();
          }
        }}
      >
        <DialogHeader className="border-b border-border/80 px-4 pt-4 pb-3">
          <div className="flex items-center justify-between gap-2 pr-8">
            <DialogTitle className="text-base font-semibold text-foreground">
              Tìm nhanh và điều hướng học tập
            </DialogTitle>
            <span className="hidden items-center gap-1 rounded-md border border-border bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground sm:inline-flex">
              <IconCommand size={12} stroke={1.75} aria-hidden="true" />
              <span>Ctrl+K</span>
            </span>
          </div>
          <DialogDescription className="text-xs text-muted-foreground">
            Nhảy nhanh tới màn hình học hoặc gõ từ tiếng Anh để tra nghĩa và lưu vào sổ từ.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 p-4">
          <div className="relative flex items-center">
            <IconSearch
              size={17}
              stroke={1.75}
              className="pointer-events-none absolute left-3 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              ref={inputRef}
              id="learner-quick-search-input"
              type="text"
              value={query}
              onChange={(ev) => onQueryChange(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' && lookupCandidate) {
                  ev.preventDefault();
                  setActiveLookupWord(lookupCandidate);
                }
              }}
              placeholder="Tìm tính năng hoặc tra từ tiếng Anh…"
              aria-label="Tìm tính năng hoặc tra từ tiếng Anh"
              className="min-h-11 pl-9"
            />
          </div>

          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto pr-0.5">
            {lookupCandidate && (
              <section
                aria-label="Tra từ tiếng Anh nhanh"
                data-testid="command-palette-dictionary-section"
                className="flex flex-col gap-2"
              >
                <p className="text-xs font-semibold text-muted-foreground">Tra từ nhanh</p>
                {activeLookupWord &&
                activeLookupWord.toLowerCase() === lookupCandidate.toLowerCase() ? (
                  <div className="rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-4">
                    <WordLookupCard
                      word={activeLookupWord}
                      enrollmentId={effectiveEnrollmentId}
                      skill="reading"
                      sourceLabel="Tra nhanh Ctrl+K"
                      onWordNavigated={(nextWord) => {
                        setActiveLookupWord(nextWord);
                        onQueryChange(nextWord);
                        setRecentLookups(readRecentDictionaryLookups());
                      }}
                      onClose={() => {
                        setActiveLookupWord(null);
                        setRecentLookups(readRecentDictionaryLookups());
                      }}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    data-testid="command-palette-lookup-btn"
                    onClick={() => setActiveLookupWord(lookupCandidate)}
                    className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-[10px] border border-[color:var(--learner-accent-border)] bg-learner-accent-soft px-3.5 py-2.5 text-left text-sm font-semibold text-[color:var(--learner-accent-ink)] transition-colors hover:bg-learner-teal-soft focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <IconBook2 size={17} stroke={1.8} className="shrink-0" aria-hidden="true" />
                      <span className="truncate">Tra từ “{lookupCandidate}”</span>
                    </span>
                    <span className="shrink-0 rounded-md border border-current/25 px-2 py-0.5 text-[11px] font-medium">
                      Enter
                    </span>
                  </button>
                )}
              </section>
            )}
            {!activeLookupWord &&
              (matchingRecentLookups.length > 0 || matchingConfusablePairs.length > 0) && (
                <section
                  aria-label="Tra gần đây và cặp từ dễ nhầm"
                  data-testid="command-palette-quick-dictionary"
                  className="flex flex-col gap-3"
                >
                  {matchingRecentLookups.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <p className="m-0 text-xs font-semibold text-muted-foreground">Tra gần đây</p>
                      <div className="flex flex-wrap gap-1.5">
                        {matchingRecentLookups.map((word) => (
                          <button
                            key={word}
                            type="button"
                            data-testid="command-palette-recent-chip"
                            onClick={() => openDictionaryLookup(word)}
                            className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {word}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {matchingConfusablePairs.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <p className="m-0 text-xs font-semibold text-muted-foreground">
                        Cặp từ dễ nhầm
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {matchingConfusablePairs.map((pair) => (
                          <button
                            key={pair.label}
                            type="button"
                            data-testid="command-palette-confusable-chip"
                            onClick={() => openDictionaryLookup(pair.primary)}
                            className="inline-flex min-h-9 cursor-pointer items-center rounded-full border border-[color:var(--learner-accent-border)] bg-learner-accent-soft px-3 text-xs font-medium text-[color:var(--learner-accent-ink)] transition-colors hover:bg-learner-teal-soft focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {pair.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </section>
              )}

            {filteredAttention.length > 0 && (
              <section aria-label="Cần chú ý ngay" className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-muted-foreground">Cần chú ý ngay</p>
                <div className="flex flex-col gap-2">
                  {filteredAttention.map((item) => (
                    <Link
                      key={item.id}
                      to={item.to}
                      state={commandReturnTo ? { returnTo: commandReturnTo } : undefined}
                      onClick={() => onOpenChange(false)}
                      className={cn(
                        'flex min-h-11 items-center justify-between gap-3 rounded-[10px] border p-4 text-left transition-colors hover:bg-muted/70 focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring',
                        ATTENTION_TONE_CLASSES[item.tone],
                      )}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-[6px] bg-card/75">
                          <AttentionIcon kind={item.kind} />
                        </span>
                        <div className="flex min-w-0 flex-col gap-2">
                          <span className="truncate text-[14px] leading-[16px] font-medium text-foreground">
                            {item.title}
                          </span>
                          <span className="text-[13px] leading-[16px] font-medium text-muted-foreground">
                            {item.subtitle}
                          </span>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={cn(
                          'shrink-0 text-[0.6875rem]',
                          ATTENTION_BADGE_CLASSES[item.tone],
                        )}
                      >
                        {item.badge}
                      </Badge>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            {attentionLoaded && attentionItems.length === 0 && !qLower && (
              <section
                aria-label="Cần chú ý ngay"
                className="rounded-xl border border-dashed border-border bg-muted/35 px-3 py-2.5 text-xs text-muted-foreground"
              >
                Không có việc khẩn cấp ngay lúc này. Bạn có thể chọn nhanh màn hình luyện tập bên
                dưới.
              </section>
            )}

            {(filteredDestinations.length > 0 || !lookupCandidate) && (
              <section aria-label="Đi nhanh tới màn hình học" className="flex flex-col gap-2">
                <p className="text-xs font-semibold text-muted-foreground">
                  Đi nhanh tới màn hình học
                </p>
                {filteredDestinations.length > 0 ? (
                  <div className="flex flex-col gap-1">
                    {filteredDestinations.map((dest) => (
                      <Link
                        key={dest.to}
                        to={appendEnrollmentQuery(dest.to, enrollmentId)}
                        state={commandReturnTo ? { returnTo: commandReturnTo } : undefined}
                        onClick={() => onOpenChange(false)}
                        className="flex min-h-11 items-center justify-between gap-2 rounded-[10px] p-4 text-[14px] leading-[16px] font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span className="truncate">{dest.label}</span>
                        <span className="inline-flex shrink-0 items-center gap-1.5">
                          <span className="rounded-full bg-learner-accent-soft px-2.5 py-0.5 text-[0.6875rem] font-semibold text-[color:var(--learner-accent-ink)]">
                            {dest.tag}
                          </span>
                          <IconArrowRight
                            size={14}
                            stroke={1.75}
                            className="text-muted-foreground"
                            aria-hidden="true"
                          />
                        </span>
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-border bg-muted/35 px-3 py-3 text-xs text-muted-foreground">
                    Không tìm thấy màn hình phù hợp với từ khóa "{query.trim()}".
                  </p>
                )}
              </section>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
