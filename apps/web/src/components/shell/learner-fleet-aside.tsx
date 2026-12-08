import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { FormEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useSearchParams } from 'react-router';
import {
  IconArrowRight,
  IconArrowUp,
  IconCheck,
  IconGift,
  IconHelpCircle,
  IconMessageChatbot,
  IconMessageCircle,
  IconMicrophone,
  IconMicrophoneOff,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTargetArrow,
  IconX,
} from '@tabler/icons-react';
import { ApiError, request, useLoad } from '@/api';
import type { Enrollment, Output, Plan } from '@/api';
import { skillNames, type Skill } from '@/assessment-data';
import { errorMessage } from '@/copy';
import { formatScoreWithUnit, type RubricMetadata } from '@/rubric-catalog';
import type { StageReport } from '@/stage-data';
import { Empty, Notice } from '@/ui';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { NativeSelect } from '@/components/ui/native-select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  buildContextualPrompts,
  detectCoachEntityFromLocation,
  formatCoachEngineBadge,
  listCoachThreadMessages,
  listCoachThreads,
  mapCoachMessagesToReplies,
  parseCoachMarkdownBlocks,
  streamLearnerCoach,
  type CoachEntityFocus,
  type CoachInlineToken,
  type CoachReply,
  type CoachSnapshot,
  type CoachThreadSummary,
  type CoachToolResult,
} from './learner-coach-engine';

type RecommendationsResponse = Output<'/api/v1/ai-practice/recommendations'>;
type LearningPlansResponse = Output<'/api/v1/enrollments/{id}/learning-plans'>;
type StudySummaryResponse = Output<'/api/v1/ai-practice/study-summary'>;

export interface PendingCoachPrompt {
  prompt: string;
  entity?: CoachEntityFocus | null | undefined;
  nonce: number;
}

export interface LearnerDashboardAsideContext {
  enrollment: Enrollment;
  plan?: Plan | undefined;
  scale: RubricMetadata;
  recs: RecommendationsResponse | null;
  recsError?: string | undefined;
  onReloadRecs: () => void;
  studySummary: StudySummaryResponse | null;
  overallBadgeText: string;
  weakestSkillLabel?: string | undefined;
  bestStatLabel: string;
  bestStatValue: string;
  dueReviewCount: number;
  dailyUsed: number;
  dailyLimit: number | null;
  completedStages: number;
  totalStages: number;
  thresholdPoints: ReadonlyArray<{ label: string; ratio: number; formatted: string }>;
  targetRatio: number | null;
  targetLabel?: string | undefined;
  thresholdSummary: string;
  thresholdEmptyText?: string | undefined;
  topRec?: { skill: Skill; topicTitle: string; rationale: string } | undefined;
  weakestSkill?: { skill: Skill; latestScore: number | null; scaleMax: number | null } | undefined;
}

export interface LearnerDashboardPendingState {
  enrollmentId: string | null;
  status: 'idle' | 'loading' | 'error';
}

interface LearnerAsideContextValue {
  asideHost: HTMLDivElement | null;
  setAsideHost: (node: HTMLDivElement | null) => void;
  hasCustomAside: boolean;
  setHasCustomAside: (active: boolean) => void;
  aiOpen: boolean;
  setAiOpen: (open: boolean) => void;
  toggleAiOpen: () => void;
  openTour?: (() => void) | undefined;
  coachContext: CoachEntityFocus | null;
  setCoachContext: (entity: CoachEntityFocus | null) => void;
  setDashboardContext: (ctx: LearnerDashboardAsideContext | null) => void;
  setDashboardPendingState: (state: LearnerDashboardPendingState) => void;
  pendingCoachPrompt: PendingCoachPrompt | null;
  consumePendingCoachPrompt: () => void;
  openCoachWithContext: (opts: {
    entity?: CoachEntityFocus | null | undefined;
    prompt?: string | undefined;
  }) => void;
}

const DEFAULT_PENDING_STATE: LearnerDashboardPendingState = {
  enrollmentId: null,
  status: 'idle',
};

const LearnerAsideContext = createContext<LearnerAsideContextValue | null>(null);
const LearnerDashboardDataContext = createContext<LearnerDashboardAsideContext | null>(null);
const LearnerDashboardPendingContext =
  createContext<LearnerDashboardPendingState>(DEFAULT_PENDING_STATE);

export function useLearnerAside() {
  return useContext(LearnerAsideContext);
}

export function LearnerAsideProvider({
  children,
  aiOpen,
  setAiOpen,
  toggleAiOpen,
  onOpenTour,
}: {
  children: ReactNode;
  aiOpen: boolean;
  setAiOpen: (open: boolean) => void;
  toggleAiOpen: () => void;
  onOpenTour?: (() => void) | undefined;
}) {
  const [asideHost, setAsideHost] = useState<HTMLDivElement | null>(null);
  const [hasCustomAside, setHasCustomAside] = useState(false);
  const [coachContext, setCoachContext] = useState<CoachEntityFocus | null>(null);
  const [dashboardContext, setDashboardContext] = useState<LearnerDashboardAsideContext | null>(
    null,
  );
  const [dashboardPendingState, setDashboardPendingState] =
    useState<LearnerDashboardPendingState>(DEFAULT_PENDING_STATE);
  const [pendingCoachPrompt, setPendingCoachPrompt] = useState<PendingCoachPrompt | null>(null);
  const pendingNonceRef = useRef(0);

  const openCoachWithContext = useCallback(
    (opts: { entity?: CoachEntityFocus | null | undefined; prompt?: string | undefined }) => {
      if (opts.entity !== undefined) {
        setCoachContext(opts.entity);
      }
      if (opts.prompt && opts.prompt.trim()) {
        pendingNonceRef.current += 1;
        setPendingCoachPrompt({
          prompt: opts.prompt.trim(),
          entity: opts.entity,
          nonce: pendingNonceRef.current,
        });
      }
      setAiOpen(true);
    },
    [setAiOpen],
  );

  const consumePendingCoachPrompt = useCallback(() => {
    setPendingCoachPrompt(null);
  }, []);

  const asideValue = useMemo<LearnerAsideContextValue>(
    () => ({
      asideHost,
      setAsideHost,
      hasCustomAside,
      setHasCustomAside,
      aiOpen,
      setAiOpen,
      toggleAiOpen,
      openTour: onOpenTour,
      coachContext,
      setCoachContext,
      setDashboardContext,
      setDashboardPendingState,
      pendingCoachPrompt,
      consumePendingCoachPrompt,
      openCoachWithContext,
    }),
    [
      asideHost,
      hasCustomAside,
      aiOpen,
      setAiOpen,
      toggleAiOpen,
      onOpenTour,
      coachContext,
      pendingCoachPrompt,
      consumePendingCoachPrompt,
      openCoachWithContext,
    ],
  );

  return (
    <LearnerAsideContext.Provider value={asideValue}>
      <LearnerDashboardPendingContext.Provider value={dashboardPendingState}>
        <LearnerDashboardDataContext.Provider value={dashboardContext}>
          {children}
        </LearnerDashboardDataContext.Provider>
      </LearnerDashboardPendingContext.Provider>
    </LearnerAsideContext.Provider>
  );
}

export function LearnerAsidePortal({ children }: { children: ReactNode }) {
  const ctx = useContext(LearnerAsideContext);
  const setHasCustomAside = ctx?.setHasCustomAside;

  useEffect(() => {
    if (!setHasCustomAside) return;
    setHasCustomAside(true);
    return () => setHasCustomAside(false);
  }, [setHasCustomAside]);

  return ctx?.aiOpen && ctx?.asideHost ? createPortal(children, ctx.asideHost) : null;
}

interface BrowserSpeechRecognitionResult {
  readonly 0?: { readonly transcript?: string };
}

interface BrowserSpeechRecognitionEvent {
  readonly results?: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export interface CoachAskErrorState {
  message: string;
  needsConsent: boolean;
}

export interface CoachStreamingState {
  question: string;
  thought: string;
  toolStatus: string | null;
  answer: string;
  toolResults: CoachToolResult[];
}

export function useLearnerCoachChat(enrollmentId: string | undefined, pathname: string) {
  const asideCtx = useLearnerAside();
  const [threads, setThreads] = useState<CoachThreadSummary[]>([]);
  const [threadsSupported, setThreadsSupported] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [replies, setReplies] = useState<CoachReply[]>([]);
  const [dismissedActionIds, setDismissedActionIds] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [streaming, setStreaming] = useState<CoachStreamingState | null>(null);
  const [coachError, setCoachError] = useState<CoachAskErrorState | null>(null);
  const [dismissedRouteEntityId, setDismissedRouteEntityId] = useState<string | null>(null);
  const requestSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);

  const routeEntity = detectCoachEntityFromLocation(pathname);
  const activeEntity: CoachEntityFocus | null =
    asideCtx?.coachContext ??
    (routeEntity && routeEntity.entityId !== dismissedRouteEntityId ? routeEntity : null);

  function abortInFlight() {
    abortRef.current?.abort();
    abortRef.current = null;
  }

  useEffect(() => {
    return () => {
      abortInFlight();
    };
  }, []);

  useEffect(() => {
    abortInFlight();
    requestSeqRef.current += 1;
    setAsking(false);
    setStreaming(null);
    setCoachError(null);
    setReplies([]);
    setThreads([]);
    setThreadsSupported(false);
    setActiveThreadId(null);
    setDismissedActionIds(new Set());

    if (!enrollmentId) return undefined;
    const ctrl = new AbortController();
    void listCoachThreads(enrollmentId, ctrl.signal)
      .then((items) => {
        if (!ctrl.signal.aborted) {
          setThreadsSupported(true);
          setThreads(Array.isArray(items) ? items : []);
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) {
          setThreadsSupported(false);
        }
      });
    return () => ctrl.abort();
  }, [enrollmentId]);

  async function selectThread(threadId: string) {
    abortInFlight();
    const reqId = ++requestSeqRef.current;
    setAsking(false);
    setStreaming(null);
    setCoachError(null);
    if (!threadId) {
      setActiveThreadId(null);
      setReplies([]);
      return;
    }
    setActiveThreadId(threadId);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const res = await listCoachThreadMessages(threadId, ctrl.signal);
      if (reqId !== requestSeqRef.current || ctrl.signal.aborted) return;
      setReplies(mapCoachMessagesToReplies(res));
    } catch (caught) {
      if (reqId !== requestSeqRef.current || ctrl.signal.aborted) return;
      setCoachError({ message: errorMessage(caught), needsConsent: false });
    } finally {
      if (abortRef.current === ctrl) {
        abortRef.current = null;
      }
    }
  }

  function startNewThread() {
    abortInFlight();
    requestSeqRef.current += 1;
    setAsking(false);
    setStreaming(null);
    setActiveThreadId(null);
    setReplies([]);
    setCoachError(null);
  }

  function clearEntity() {
    if (asideCtx?.coachContext) {
      asideCtx.setCoachContext(null);
    }
    if (routeEntity) {
      setDismissedRouteEntityId(routeEntity.entityId);
    }
  }

  async function submitQuestion(
    rawQuery: string,
    onBeforeSend?: () => void,
    entityOverride?: CoachEntityFocus | null,
  ): Promise<boolean> {
    const query = rawQuery.trim();
    if (!query || asking) return false;
    onBeforeSend?.();
    if (!enrollmentId) {
      setCoachError({
        message: 'Chưa có hồ sơ học đang hoạt động để hỏi Alex.',
        needsConsent: false,
      });
      return false;
    }

    abortInFlight();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    const reqId = ++requestSeqRef.current;
    const effectiveEntity = entityOverride !== undefined ? entityOverride : activeEntity;
    setAsking(true);
    setCoachError(null);
    setStreaming({
      question: query,
      thought: '',
      toolStatus: null,
      answer: '',
      toolResults: [],
    });

    let receivedStreamError = false;
    try {
      const finalReply = await streamLearnerCoach({
        enrollmentId,
        question: query,
        pathname,
        threadId: activeThreadId ?? undefined,
        entity: effectiveEntity,
        signal: ctrl.signal,
        onEvent(ev) {
          if (reqId !== requestSeqRef.current) return;
          if (ev.type === 'meta') {
            // Do NOT pin activeThreadId on meta: new threads are persisted atomically only on 'done',
            // so committing an unpersisted thread_id here would 404-brick retries after a stream error/abort.
          } else if (ev.type === 'thought') {
            setStreaming((prev) => (prev ? { ...prev, thought: prev.thought + ev.text } : prev));
          } else if (ev.type === 'tool_status') {
            setStreaming((prev) =>
              prev ? { ...prev, toolStatus: ev.status === 'running' ? ev.message : null } : prev,
            );
          } else if (ev.type === 'delta') {
            setStreaming((prev) => (prev ? { ...prev, answer: prev.answer + ev.text } : prev));
          } else if (ev.type === 'tool_result') {
            setStreaming((prev) =>
              prev ? { ...prev, toolResults: [...prev.toolResults, ev.result] } : prev,
            );
          } else if (ev.type === 'error') {
            receivedStreamError = true;
            setCoachError({
              message: ev.message || 'Alex tạm thời gặp sự cố kết nối.',
              needsConsent: ev.code === 'AI_CONSENT_REQUIRED',
            });
          }
        },
      });
      if (reqId !== requestSeqRef.current) return false;
      if (finalReply) {
        if (finalReply.threadId) {
          setActiveThreadId(finalReply.threadId);
        }
        setReplies((prev) => [finalReply, ...prev].slice(0, 12));
        if (threadsSupported) {
          void listCoachThreads(enrollmentId)
            .then((items) => {
              if (reqId === requestSeqRef.current) {
                setThreads(Array.isArray(items) ? items : []);
              }
            })
            .catch(() => undefined);
        }
      } else if (!receivedStreamError) {
        setCoachError({
          message:
            'Kết nối với Alex bị gián đoạn trước khi hoàn tất câu trả lời. Bạn hãy thử gửi lại.',
          needsConsent: false,
        });
      }
      return Boolean(finalReply);
    } catch (caught) {
      if (reqId !== requestSeqRef.current || ctrl.signal.aborted) return false;
      const needsConsent = caught instanceof ApiError && caught.code === 'AI_CONSENT_REQUIRED';
      setCoachError({
        message: errorMessage(caught),
        needsConsent,
      });
      return false;
    } finally {
      if (reqId === requestSeqRef.current) {
        setAsking(false);
        setStreaming(null);
        abortRef.current = null;
      }
    }
  }

  // Automatically trigger prompt queued via openCoachWithContext (e.g., "Alex chữa đề này")
  const pendingNonce = asideCtx?.pendingCoachPrompt?.nonce;
  useEffect(() => {
    const pending = asideCtx?.pendingCoachPrompt;
    if (!pending || !enrollmentId || asking) return;
    asideCtx.consumePendingCoachPrompt();
    void submitQuestion(pending.prompt, undefined, pending.entity);
  }, [pendingNonce, enrollmentId, asking]);

  function dismissAction(replyId: string) {
    setDismissedActionIds((prev) => {
      const next = new Set(prev);
      next.add(replyId);
      return next;
    });
  }

  function clearReplies() {
    startNewThread();
  }

  return {
    threads,
    threadsSupported,
    activeThreadId,
    activeEntity,
    replies,
    streaming,
    dismissedActionIds,
    asking,
    coachError,
    selectThread,
    startNewThread,
    clearEntity,
    submitQuestion,
    dismissAction,
    clearReplies,
  };
}

export type LearnerCoachChatHandle = ReturnType<typeof useLearnerCoachChat>;

function renderCoachInlineTokens(tokens: readonly CoachInlineToken[]) {
  return tokens.map((token, idx) => {
    if (token.type === 'bold') {
      return (
        <strong key={idx} className="font-semibold text-foreground">
          {token.text}
        </strong>
      );
    }
    if (token.type === 'italic') {
      return (
        <em key={idx} className="italic">
          {token.text}
        </em>
      );
    }
    if (token.type === 'code') {
      return (
        <code
          key={idx}
          className="break-all rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground"
        >
          {token.text}
        </code>
      );
    }
    return <span key={idx}>{token.text}</span>;
  });
}

function CoachMarkdownText({ text }: { text: string }) {
  const blocks = parseCoachMarkdownBlocks(text);
  if (blocks.length === 0) {
    return (
      <p className="m-0 min-w-0 break-words whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
        {text}
      </p>
    );
  }
  return (
    <div className="flex min-w-0 flex-col gap-1.5 break-words text-xs leading-relaxed text-muted-foreground">
      {blocks.map((block, blockIdx) =>
        block.type === 'list' ? (
          <ul key={blockIdx} className="m-0 flex flex-col gap-1 pl-4 list-disc">
            {block.items.map((itemTokens, itemIdx) => (
              <li key={itemIdx} className="min-w-0 break-words">
                {renderCoachInlineTokens(itemTokens)}
              </li>
            ))}
          </ul>
        ) : (
          <p key={blockIdx} className="m-0 min-w-0 break-words whitespace-pre-wrap">
            {block.lines.map((lineTokens, lineIdx) => (
              <span key={lineIdx}>
                {lineIdx > 0 && <br />}
                {renderCoachInlineTokens(lineTokens)}
              </span>
            ))}
          </p>
        ),
      )}
    </div>
  );
}

function CoachToolResultsList({ results }: { results: readonly CoachToolResult[] }) {
  if (results.length === 0) return null;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {results.map((tool, idx) => (
        <div
          key={`${tool.tool_name}-${idx}`}
          className="flex min-w-0 flex-col gap-1.5 overflow-hidden rounded-xl border border-primary/25 bg-primary/5 p-2.5"
        >
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 max-w-full break-words text-xs font-semibold text-foreground">
              {tool.title}
            </span>
            <Badge variant={tool.status === 'ok' ? 'default' : 'destructive'} className="shrink-0">
              {tool.tool_name === 'generate_exam'
                ? 'Đề thi mới'
                : tool.tool_name === 'create_fsrs_cards'
                  ? 'Sổ từ FSRS'
                  : 'Kiểm tra thích ứng'}
            </Badge>
          </div>
          <p className="m-0 min-w-0 max-w-full break-words text-[11px] leading-relaxed text-muted-foreground">
            {tool.summary}
          </p>
          {tool.action_to && tool.action_label && (
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              <Button variant="default" size="sm" className="min-h-11 rounded-full" asChild>
                <Link to={tool.action_to}>{tool.action_label}</Link>
              </Button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

export function LearnerCoachThreadFeed({
  coachChat,
  profileHref,
}: {
  coachChat: LearnerCoachChatHandle;
  profileHref?: string | undefined;
}) {
  return (
    <div className="flex shrink-0 flex-col gap-2.5" data-testid="learner-coach-thread-feed">
      {/* Thread Switcher + New Thread button */}
      {coachChat.threadsSupported && (
        <div className="flex items-center gap-1.5">
          <NativeSelect
            aria-label="Chọn hội thoại gần đây với Alex"
            value={coachChat.activeThreadId ?? ''}
            onChange={(e) => void coachChat.selectThread(e.target.value)}
            className="min-h-11 flex-1 text-xs"
          >
            <option value="">Hội thoại mới</option>
            {coachChat.threads.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title} ({t.message_count})
              </option>
            ))}
          </NativeSelect>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Tạo hội thoại Alex mới"
            title="Tạo hội thoại Alex mới"
            onClick={coachChat.startNewThread}
            className="size-11 min-h-11 min-w-11 shrink-0 rounded-full"
          >
            <IconPlus aria-hidden="true" />
          </Button>
        </div>
      )}

      {/* Entity Context Pill */}
      {coachChat.activeEntity && (
        <div
          className="flex items-center justify-between gap-2 rounded-full border border-primary/30 bg-primary/8 py-0 pr-0.5 pl-3 text-xs text-foreground"
          data-testid="learner-coach-entity-pill"
        >
          <span className="truncate font-medium">Đang xem: {coachChat.activeEntity.label}</span>
          <button
            type="button"
            onClick={coachChat.clearEntity}
            aria-label="Gỡ ngữ cảnh đang xem"
            className="inline-flex size-11 min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <IconX size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Live SSE Streaming Bubble */}
      {coachChat.streaming && (
        <div
          className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border border-primary/35 bg-[color:var(--learner-surface-card)] p-3"
          role="status"
          aria-live="polite"
          data-testid="learner-coach-streaming"
        >
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <span className="min-w-0 max-w-full break-words text-xs font-semibold text-foreground">
              {coachChat.streaming.question}
            </span>
            <span className="inline-flex max-w-full items-start gap-1 rounded-xl bg-learner-accent-soft px-2 py-0.5 text-[0.6875rem] font-medium text-[color:var(--learner-accent-ink)]">
              <IconSparkles
                size={12}
                stroke={1.75}
                className="mt-0.5 shrink-0"
                aria-hidden="true"
              />
              <span className="min-w-0 break-words">
                {coachChat.streaming.thought || 'Đang phân tích…'}
              </span>
            </span>
          </div>
          {coachChat.streaming.toolStatus && (
            <div className="min-w-0 break-words rounded-lg bg-muted/60 px-2.5 py-1.5 text-[11px] font-medium text-muted-foreground">
              {coachChat.streaming.toolStatus}
            </div>
          )}
          <CoachToolResultsList results={coachChat.streaming.toolResults} />
          <CoachMarkdownText text={coachChat.streaming.answer || 'Alex đang trả lời…'} />
        </div>
      )}

      <LearnerCoachInlineReplies
        replies={coachChat.replies}
        dismissedActionIds={coachChat.dismissedActionIds}
        onDismissAction={coachChat.dismissAction}
        onClearReplies={coachChat.clearReplies}
        asking={coachChat.asking && !coachChat.streaming}
        error={coachChat.coachError}
        profileHref={profileHref}
      />
    </div>
  );
}

export function LearnerCoachInlineReplies({
  replies,
  dismissedActionIds,
  onDismissAction,
  onClearReplies,
  asking = false,
  error,
  profileHref,
}: {
  replies: ReadonlyArray<CoachReply>;
  dismissedActionIds: ReadonlySet<string>;
  onDismissAction: (replyId: string) => void;
  onClearReplies?: (() => void) | undefined;
  asking?: boolean;
  error?: CoachAskErrorState | null;
  profileHref?: string | undefined;
}) {
  if (replies.length === 0 && !asking && !error) return null;

  return (
    <div
      className="flex shrink-0 flex-col gap-2.5"
      data-testid="learner-coach-live-replies"
      aria-live="polite"
    >
      {asking && (
        <div
          className="rounded-xl border border-border bg-muted/45 px-3 py-2 text-xs text-muted-foreground"
          role="status"
          data-testid="learner-coach-asking"
        >
          Alex đang phân tích dữ liệu học của bạn…
        </div>
      )}
      {error && (
        <div className="flex flex-col gap-2" data-testid="learner-coach-error">
          <Notice error>{error.message}</Notice>
          {error.needsConsent && profileHref && (
            <div>
              <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                <Link to={profileHref}>Mở Quyền riêng tư AI</Link>
              </Button>
            </div>
          )}
        </div>
      )}
      {replies.map((reply) => {
        const showAction = Boolean(reply.actionCard) && !dismissedActionIds.has(reply.id);
        const engineBadge = formatCoachEngineBadge(reply.modelName, reply.providerName);
        return (
          <div
            key={reply.id}
            className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3"
          >
            <div className="flex min-w-0 flex-col items-start gap-1.5">
              <span className="min-w-0 max-w-full break-words text-xs font-semibold text-foreground">
                {reply.question}
              </span>
              <span className="inline-flex max-w-full items-start gap-1 rounded-xl bg-learner-accent-soft px-2 py-0.5 text-[0.6875rem] font-medium text-[color:var(--learner-accent-ink)]">
                <IconSparkles
                  size={12}
                  stroke={1.75}
                  className="mt-0.5 shrink-0"
                  aria-hidden="true"
                />
                <span className="min-w-0 break-words">{reply.thoughtSummary}</span>
              </span>
            </div>
            <CoachMarkdownText text={reply.answer} />
            {engineBadge && (
              <div className="flex items-center justify-end">
                <Badge
                  variant={engineBadge.isLocalOrInternal ? 'success' : 'secondary'}
                  className="px-2 py-0 text-[10px] font-medium"
                >
                  {engineBadge.label}
                </Badge>
              </div>
            )}
            {reply.toolResults && reply.toolResults.length > 0 && (
              <CoachToolResultsList results={reply.toolResults} />
            )}
            {showAction && reply.actionCard && (
              <div className="flex min-w-0 flex-col gap-2 overflow-hidden rounded-xl border border-border bg-muted/45 p-2.5">
                <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 max-w-full break-words text-xs font-semibold text-foreground">
                    {reply.actionCard.title}
                  </span>
                  <Badge variant="info" className="shrink-0">
                    {reply.actionCard.badge}
                  </Badge>
                </div>
                <p className="min-w-0 max-w-full break-words text-[11px] leading-relaxed text-muted-foreground">
                  {reply.actionCard.detail}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className="min-h-11 rounded-full bg-learner-accent-soft text-[color:var(--learner-accent-ink)]"
                    asChild
                  >
                    <Link to={reply.actionCard.primaryTo}>{reply.actionCard.primaryLabel}</Link>
                  </Button>
                  {reply.actionCard.secondaryTo && reply.actionCard.secondaryLabel && (
                    <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                      <Link to={reply.actionCard.secondaryTo}>
                        {reply.actionCard.secondaryLabel}
                      </Link>
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 rounded-full"
                    onClick={() => onDismissAction(reply.id)}
                  >
                    Để sau
                  </Button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      {onClearReplies && replies.length > 1 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClearReplies}
            className="min-h-11 cursor-pointer rounded-full px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            Xóa lịch sử hỏi nhanh
          </button>
        </div>
      )}
    </div>
  );
}

type CoachSubmitResult = boolean | void;

export function LearnerCoachComposer({
  inputId,
  value,
  onChange,
  onSubmitQuery,
  convoBaseHref,
  busy = false,
  visible = true,
}: {
  inputId: string;
  value: string;
  onChange: (next: string) => void;
  onSubmitQuery: (query: string) => CoachSubmitResult | Promise<CoachSubmitResult>;
  convoBaseHref: string;
  busy?: boolean;
  visible?: boolean;
}) {
  const [listening, setListening] = useState(false);
  const [micMessage, setMicMessage] = useState<string | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const latestValueRef = useRef(value);
  latestValueRef.current = value;

  useEffect(() => {
    if (!visible && recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // Ignore browser teardown errors when hiding panel.
      }
      recognitionRef.current = null;
      setListening(false);
    }
  }, [visible]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // Ignore browser teardown errors when unmounting.
      }
      recognitionRef.current = null;
    };
  }, []);

  function stopDictation() {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore already stopped recognizer.
    }
    recognitionRef.current = null;
    setListening(false);
  }

  function handleToggleDictation() {
    if (listening) {
      stopDictation();
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      setMicMessage(
        'Trình duyệt chưa hỗ trợ nhập giọng nói trực tiếp; bạn hãy gõ câu hỏi hoặc mở Nói 1-1.',
      );
      return;
    }

    setMicMessage(null);
    try {
      const recognizer = new Ctor();
      recognizer.lang = 'vi-VN';
      recognizer.interimResults = false;
      recognizer.maxAlternatives = 1;
      recognizer.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          const current = latestValueRef.current.trim();
          onChange(current ? `${current} ${transcript}` : transcript);
        }
      };
      recognizer.onerror = (event) => {
        setListening(false);
        recognitionRef.current = null;
        if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
          setMicMessage('Chưa có quyền micro; hãy cấp quyền trình duyệt để đọc câu hỏi.');
        } else {
          setMicMessage('Không nhận diện được giọng nói, bạn thử nói lại hoặc gõ trực tiếp.');
        }
      };
      recognizer.onend = () => {
        setListening(false);
        recognitionRef.current = null;
      };
      recognitionRef.current = recognizer;
      setListening(true);
      recognizer.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      setMicMessage('Không thể khởi tạo micro trên trình duyệt này.');
    }
  }

  async function handleSubmit(ev: FormEvent) {
    ev.preventDefault();
    if (busy) return;
    if (listening) stopDictation();
    const cleaned = value.trim();
    if (!cleaned) return;
    setMicMessage(null);
    onChange('');
    const ok = await onSubmitQuery(cleaned);
    if (ok === false && latestValueRef.current === '') {
      onChange(cleaned);
    }
  }

  return (
    <form
      onSubmit={(ev) => {
        void handleSubmit(ev);
      }}
      className="mt-auto flex shrink-0 flex-col gap-1.5 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-2"
    >
      {listening && (
        <div
          className="flex items-center justify-between gap-2 rounded-xl bg-learner-accent-soft px-2.5 py-1.5 text-xs text-[color:var(--learner-accent-ink)]"
          role="status"
          data-testid="learner-coach-listening"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            <IconMicrophone size={14} stroke={1.9} aria-hidden="true" />
            <span>Đang nghe giọng nói…</span>
          </span>
          <button
            type="button"
            onClick={stopDictation}
            className="min-h-11 cursor-pointer rounded-full px-3 text-xs font-semibold underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
          >
            Dừng nghe
          </button>
        </div>
      )}

      {micMessage && (
        <p
          className="rounded-xl border border-status-warning-border bg-status-warning-bg px-2.5 py-1.5 text-[11px] leading-relaxed text-status-warning-fg"
          role="status"
          data-testid="learner-coach-mic-fallback"
        >
          {micMessage}
        </p>
      )}

      <label htmlFor={inputId} className="sr-only">
        Hỏi Alex (Gia sư AI) điều gì...
      </label>
      <input
        id={inputId}
        type="text"
        value={value}
        onChange={(ev) => onChange(ev.target.value)}
        placeholder="Hỏi Alex (Gia sư AI) điều gì..."
        className="min-h-11 w-full border-0 bg-transparent px-1.5 text-xs text-foreground outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between gap-2">
        <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
          <Link to={convoBaseHref} aria-label="Mở luyện nói 1-1 với AI">
            <IconMessageCircle data-icon="inline-start" aria-hidden="true" />
            <span>Nói 1-1</span>
          </Link>
        </Button>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            variant={listening ? 'default' : 'outline'}
            size="icon"
            className="min-h-11 min-w-11 rounded-full"
            aria-label={listening ? 'Dừng thu giọng nói AI' : 'Thu giọng nói AI'}
            aria-pressed={listening}
            data-testid="learner-coach-mic-btn"
            onClick={handleToggleDictation}
          >
            {listening ? (
              <IconMicrophoneOff aria-hidden="true" />
            ) : (
              <IconMicrophone aria-hidden="true" />
            )}
          </Button>
          <Button
            type="submit"
            size="icon"
            disabled={busy}
            className={cn('min-h-11 min-w-11 rounded-full')}
            aria-label={
              busy ? 'Đang gửi câu hỏi cho Alex (Gia sư AI)' : 'Đặt câu hỏi cho Alex (Gia sư AI)'
            }
          >
            <IconArrowUp aria-hidden="true" />
          </Button>
        </div>
      </div>
    </form>
  );
}

export function LearnerTourTriggerButton({
  onOpenTour,
}: {
  onOpenTour?: (() => void) | undefined;
}) {
  if (!onOpenTour) return null;
  return (
    <button
      type="button"
      data-testid="learner-tour-trigger"
      onClick={onOpenTour}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
    >
      <IconHelpCircle size={15} stroke={1.75} aria-hidden="true" />
      <span>Hướng dẫn nhanh</span>
    </button>
  );
}

function ThresholdSparkChart({
  values,
  targetRatio,
  targetLabel,
  summaryText,
  emptyText,
}: {
  values: readonly { label: string; ratio: number; formatted: string }[];
  targetRatio: number | null;
  targetLabel?: string | undefined;
  summaryText: string;
  emptyText?: string | undefined;
}) {
  if (values.length < 2) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-muted/40 px-3 py-2.5 text-xs text-muted-foreground">
        {emptyText ?? `Chưa đủ điểm để vẽ xu hướng${targetLabel ? ` (${targetLabel})` : ''}.`}
      </div>
    );
  }

  const width = 280;
  const height = 96;
  const padX = 12;
  const padTop = 14;
  const padBottom = 14;
  const plotHeight = height - padTop - padBottom;
  const clamp = (value: number) => Math.max(0.04, Math.min(0.98, value));
  const yFor = (ratio: number) => padTop + (1 - clamp(ratio)) * plotHeight;
  const targetY = targetRatio !== null ? yFor(targetRatio) : null;

  const stepX = (width - padX * 2) / Math.max(1, values.length - 1);
  const points = values.map((item, index) => ({
    x: padX + index * stepX,
    y: yFor(item.ratio),
  }));
  const linePath = points
    .map((pt, index) => `${index === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ');
  const lastPoint = points[points.length - 1];

  return (
    <figure className="m-0">
      <svg viewBox={`0 0 ${width} ${height}`} className="h-16 w-full" aria-hidden="true">
        {targetY !== null && targetLabel && (
          <>
            <rect
              x={0}
              y={targetY}
              width={width}
              height={Math.max(8, height - targetY)}
              rx={6}
              fill="var(--learner-coral-soft)"
            />
            <line
              x1={0}
              x2={width}
              y1={targetY}
              y2={targetY}
              stroke="var(--learner-dot-coral)"
              strokeWidth="1.2"
              strokeDasharray="4 4"
            />
            <text
              x={padX}
              y={Math.max(11, targetY - 5)}
              fill="var(--learner-coral)"
              fontSize="10"
              fontWeight="600"
            >
              {targetLabel}
            </text>
          </>
        )}
        <path
          d={linePath}
          fill="none"
          stroke="var(--primary)"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {lastPoint && (
          <>
            <circle
              cx={lastPoint.x}
              cy={lastPoint.y}
              r="5.5"
              fill="var(--card)"
              stroke="var(--learner-dot-coral)"
              strokeWidth="2"
            />
            <circle cx={lastPoint.x} cy={lastPoint.y} r="2.6" fill="var(--learner-dot-coral)" />
          </>
        )}
      </svg>
      <figcaption className="sr-only">{summaryText}</figcaption>
    </figure>
  );
}

interface CachedDashboardCoachData {
  enrollmentId: string;
  recs: RecommendationsResponse | undefined;
  plan: Plan | undefined;
  scale: RubricMetadata | undefined;
  studySummary: StudySummaryResponse | undefined;
}

export function LearnerDefaultCoachPanel() {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  const asideCtx = useLearnerAside();
  const rawDashboardCtx = useContext(LearnerDashboardDataContext);
  const dashboardPending = useContext(LearnerDashboardPendingContext);
  const pendingEnrollmentId = dashboardPending.enrollmentId;
  const enrollmentParam = searchParams.get('ho-so') ?? undefined;
  const isTodayRoute = pathname === '/student' || pathname === '/student/';
  const dashboardCtx =
    rawDashboardCtx && (!enrollmentParam || rawDashboardCtx.enrollment.id === enrollmentParam)
      ? rawDashboardCtx
      : null;
  const [coachTab, setCoachTab] = useState<'chat' | 'feed' | 'goals'>('chat');
  const [draft, setDraft] = useState('');
  const [dismissedIndex, setDismissedIndex] = useState(0);
  const [enrollmentRefreshTick, setEnrollmentRefreshTick] = useState(0);
  const [cachedDash, setCachedDash] = useState<CachedDashboardCoachData | null>(null);
  const prevEnrollmentIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    const onEnrollmentsChanged = () => {
      setCachedDash(null);
      setEnrollmentRefreshTick((tick) => tick + 1);
    };
    window.addEventListener('fluentduo:enrollments-changed', onEnrollmentsChanged);
    return () => window.removeEventListener('fluentduo:enrollments-changed', onEnrollmentsChanged);
  }, []);

  useEffect(() => {
    if (!dashboardCtx) return;
    setCachedDash({
      enrollmentId: dashboardCtx.enrollment.id,
      recs: dashboardCtx.recs ?? undefined,
      plan: dashboardCtx.plan,
      scale: dashboardCtx.scale,
      studySummary: dashboardCtx.studySummary ?? undefined,
    });
  }, [dashboardCtx, enrollmentRefreshTick]);

  const waitingForTodayOwner =
    !dashboardCtx &&
    dashboardPending.status !== 'error' &&
    (isTodayRoute ||
      Boolean(
        dashboardPending.status === 'loading' &&
        pendingEnrollmentId &&
        (!enrollmentParam || enrollmentParam === pendingEnrollmentId),
      ));
  const reusableCache =
    cachedDash &&
    (enrollmentParam
      ? enrollmentParam === cachedDash.enrollmentId
      : pendingEnrollmentId
        ? pendingEnrollmentId === cachedDash.enrollmentId
        : true)
      ? cachedDash
      : null;
  const skipRemoteLoad = Boolean(dashboardCtx) || Boolean(reusableCache) || waitingForTodayOwner;

  const ctxLoad = useLoad(
    skipRemoteLoad
      ? 'fleet-aside:skip:' +
          (dashboardCtx?.enrollment.id ??
            pendingEnrollmentId ??
            reusableCache?.enrollmentId ??
            'dashboard') +
          ':' +
          enrollmentRefreshTick
      : 'fleet-aside:' + (enrollmentParam ?? 'first') + ':' + enrollmentRefreshTick,
    async (signal) => {
      if (skipRemoteLoad) {
        return {
          skipped: true,
          enrollmentId:
            dashboardCtx?.enrollment.id ?? pendingEnrollmentId ?? reusableCache?.enrollmentId,
          recs: undefined,
          plan: undefined,
          stage: undefined,
          studySummary: undefined,
        };
      }
      let targetEnrollmentId = enrollmentParam;
      if (!targetEnrollmentId) {
        const list = await request<Output<'/api/v1/enrollments'>>('/enrollments?limit=1', {
          signal,
        });
        const first: Enrollment | undefined = Array.isArray(list?.items)
          ? list.items[0]
          : undefined;
        targetEnrollmentId = first?.id;
      }
      if (!targetEnrollmentId) {
        return {
          skipped: false,
          enrollmentId: undefined,
          recs: undefined,
          plan: undefined,
          stage: undefined,
          studySummary: undefined,
        };
      }
      const encodedId = encodeURIComponent(targetEnrollmentId);
      const [recs, plansRes, studySummary] = await Promise.all([
        request<RecommendationsResponse>(
          '/ai-practice/recommendations?enrollment_id=' + encodedId,
          {
            signal,
          },
        ).catch(() => undefined),
        request<LearningPlansResponse>('/enrollments/' + encodedId + '/learning-plans?limit=1', {
          signal,
        }).catch(() => undefined),
        request<StudySummaryResponse>('/ai-practice/study-summary?enrollment_id=' + encodedId, {
          signal,
        }).catch(() => undefined),
      ]);
      const plan: Plan | undefined = Array.isArray(plansRes?.items) ? plansRes.items[0] : undefined;
      const stage =
        plan?.id && !studySummary
          ? await request<StageReport>(
              '/learning-plans/' + encodeURIComponent(plan.id) + '/stage-progress',
              { signal },
            ).catch(() => undefined)
          : undefined;
      return { skipped: false, enrollmentId: targetEnrollmentId, recs, plan, stage, studySummary };
    },
    { retainOnReload: true },
  );

  const loadedData = ctxLoad.result.state === 'ready' ? ctxLoad.result.data : undefined;

  useEffect(() => {
    if (!loadedData || loadedData.skipped || !loadedData.enrollmentId) return;
    setCachedDash((prev) =>
      prev?.enrollmentId === loadedData.enrollmentId
        ? prev
        : {
            enrollmentId: loadedData.enrollmentId as string,
            recs: loadedData.recs,
            plan: loadedData.plan,
            scale: undefined,
            studySummary: loadedData.studySummary,
          },
    );
  }, [loadedData]);
  const enrollmentId =
    enrollmentParam ??
    dashboardCtx?.enrollment.id ??
    pendingEnrollmentId ??
    reusableCache?.enrollmentId ??
    loadedData?.enrollmentId;

  useEffect(() => {
    if (
      prevEnrollmentIdRef.current &&
      enrollmentId &&
      prevEnrollmentIdRef.current !== enrollmentId
    ) {
      setDraft('');
      setDismissedIndex(0);
    }
    if (enrollmentId) {
      prevEnrollmentIdRef.current = enrollmentId;
    }
  }, [enrollmentId]);
  const recs = dashboardCtx
    ? (dashboardCtx.recs ?? undefined)
    : (reusableCache?.recs ?? loadedData?.recs);
  const plan = dashboardCtx ? dashboardCtx.plan : (reusableCache?.plan ?? loadedData?.plan);
  const scale = dashboardCtx?.scale ?? reusableCache?.scale;
  const stage = loadedData?.stage;
  const studySummary = dashboardCtx
    ? (dashboardCtx.studySummary ?? undefined)
    : (reusableCache?.studySummary ?? loadedData?.studySummary);

  const recList = Array.isArray(recs?.recommendations) ? recs.recommendations : [];
  const hasRealRecs = Array.isArray(recs?.recommendations);
  const suffix = enrollmentId ? '?ho-so=' + encodeURIComponent(enrollmentId) : '';
  const practiceHref = '/student/tu-luyen' + suffix;
  const convoBaseHref =
    '/student/tu-luyen' + (suffix ? suffix + '&che-do=tro-chuyen' : '?che-do=tro-chuyen');
  const activeRec = recList.length > 0 ? recList[dismissedIndex % recList.length] : undefined;
  const applyHref = activeRec
    ? practiceHref +
      (practiceHref.includes('?') ? '&' : '?') +
      'ky-nang=' +
      encodeURIComponent(activeRec.skill) +
      '&chu-de=' +
      encodeURIComponent(activeRec.topic_title)
    : practiceHref;

  const planTotal =
    dashboardCtx?.totalStages ??
    studySummary?.roadmap?.total_goals ??
    (Array.isArray(plan?.items) ? plan.items.length : 0);
  const stageItems = Array.isArray(stage?.items) ? stage.items : [];
  const completedStages =
    dashboardCtx?.completedStages ??
    studySummary?.roadmap?.completed_goals ??
    stageItems.filter((item) => item.status === 'completed').length;
  const currentRatio =
    planTotal > 0 ? Math.min(100, Math.round((completedStages / planTotal) * 100)) : 0;
  const dailyUsed =
    dashboardCtx?.dailyUsed ?? (typeof recs?.daily_used === 'number' ? recs.daily_used : 0);
  const dailyLimit =
    dashboardCtx !== null
      ? dashboardCtx.dailyLimit
      : typeof recs?.daily_limit === 'number' && recs.daily_limit > 0
        ? recs.daily_limit
        : null;
  const dueReviewCount =
    dashboardCtx?.dueReviewCount ??
    studySummary?.vocab_deck?.due_count ??
    (typeof recs?.due_review_count === 'number' ? recs.due_review_count : 0);

  const coachSnapshot: CoachSnapshot = {
    pathname,
    enrollmentId,
    dueReviewCount,
    dailyUsed,
    dailyLimit,
    completedStages,
    totalStages: planTotal,
    topRec:
      dashboardCtx?.topRec ??
      (activeRec
        ? {
            skill: activeRec.skill,
            topicTitle: activeRec.topic_title,
            rationale: activeRec.rationale,
          }
        : undefined),
    weakestSkill: dashboardCtx?.weakestSkill,
  };
  const contextualPrompts = buildContextualPrompts(coachSnapshot);
  const reviewHref =
    '/student/on-tap' + suffix + (dueReviewCount > 0 ? (suffix ? '&' : '?') + 'den-han=1' : '');
  const coachChat = useLearnerCoachChat(enrollmentId, pathname);

  function handleAskCoach(query: string) {
    return coachChat.submitQuestion(query, () => setCoachTab('chat'));
  }

  const closeButton = asideCtx ? (
    <button
      type="button"
      data-testid="learner-ai-close"
      aria-label="Ẩn Alex · Gia sư AI"
      title="Ẩn Alex · Gia sư AI"
      onClick={() => asideCtx.setAiOpen(false)}
      className="inline-flex size-11 min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <IconX size={17} stroke={1.9} aria-hidden="true" />
    </button>
  ) : null;

  if (!enrollmentId && (ctxLoad.result.state === 'loading' || waitingForTodayOwner)) {
    return (
      <div
        data-testid="learner-ai-loading"
        className="flex h-full min-h-0 flex-1 flex-col gap-3 p-3.5"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-accent-soft text-[color:var(--learner-accent-ink)]">
              <IconMessageChatbot size={17} stroke={1.8} aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Alex · Gia sư AI
            </h2>
          </div>
          {closeButton}
        </div>
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
      </div>
    );
  }

  if (!skipRemoteLoad && ctxLoad.result.state === 'ready' && !enrollmentId) {
    return (
      <div
        data-testid="learner-ai-pre-enrollment"
        className="flex h-full min-h-0 flex-1 flex-col justify-between gap-3 p-3.5"
      >
        <div className="flex shrink-0 items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-accent-soft text-[color:var(--learner-accent-ink)]">
              <IconMessageChatbot size={17} stroke={1.8} aria-hidden="true" />
            </span>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Alex · Gia sư AI
            </h2>
          </div>
          {closeButton}
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto">
          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-card p-3.5 text-foreground">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-learner-accent-soft px-2.5 py-0.5 text-[0.6875rem] font-semibold text-[color:var(--learner-accent-ink)]">
              <IconGift size={13} stroke={2} aria-hidden="true" />
              <span>Mở khóa ngay sau buổi học thử</span>
            </span>
            <h3 className="text-sm font-semibold leading-snug text-foreground">
              Đồng hành cùng bạn giữa các buổi học 1–1
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Kích hoạt 1 buổi học thử 1–1 miễn phí (0 ₫) hoặc chọn gói học để mở toàn bộ không gian
              học tập, lịch học 1–1 và trợ lý Alex · Gia sư AI theo hồ sơ của bạn.
            </p>
          </div>

          <div className="flex flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3.5">
            <span className="text-xs font-semibold text-foreground">
              Alex hỗ trợ gì khi bạn bắt đầu học?
            </span>
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-xs text-muted-foreground">
              {[
                'Ôn tập từ vựng & sửa lỗi sau buổi học theo lịch lặp lại FSRS',
                'Tự luyện 4 kỹ năng bám sát từng chặng lộ trình giáo viên duyệt',
                'Tạo đề thi thử bấm giờ phù hợp trình độ CEFR hiện tại',
              ].map((benefit) => (
                <li key={benefit} className="flex items-start gap-2 leading-relaxed">
                  <IconCheck
                    size={15}
                    stroke={2.2}
                    className="mt-0.5 shrink-0 text-primary"
                    aria-hidden="true"
                  />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="flex shrink-0 flex-col gap-2 border-t border-border pt-3">
          <Button
            size="sm"
            className="min-h-11 w-full justify-between rounded-xl px-3.5 text-xs font-semibold"
            asChild
          >
            <Link to="/student/khoa-hoc" onClick={() => asideCtx?.setAiOpen(false)}>
              <span>Nhận học thử miễn phí</span>
              <IconArrowRight data-icon="inline-end" stroke={1.85} aria-hidden="true" />
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            className="min-h-11 w-full justify-between rounded-xl px-3.5 text-xs font-medium"
            asChild
          >
            <Link to="/student/lo-trinh" onClick={() => asideCtx?.setAiOpen(false)}>
              <span>Xem lộ trình đề xuất</span>
              <IconArrowRight data-icon="inline-end" stroke={1.75} aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  const hasActiveChat =
    coachChat.replies.length > 0 ||
    Boolean(coachChat.streaming) ||
    coachChat.asking ||
    Boolean(coachChat.activeEntity);

  return (
    <div
      role={dashboardCtx ? 'region' : undefined}
      aria-label={dashboardCtx ? 'Tự luyện AI giữa buổi học' : undefined}
      className="flex h-full min-h-0 flex-1 flex-col justify-between gap-2 p-3"
    >
      <Tabs
        value={coachTab}
        onValueChange={(value) =>
          setCoachTab(value === 'feed' ? 'feed' : value === 'goals' ? 'goals' : 'chat')
        }
        className="flex min-h-0 flex-1 flex-col gap-2"
      >
        <div className="flex shrink-0 flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-learner-accent-soft text-[color:var(--learner-accent-ink)]">
                <IconMessageChatbot size={17} stroke={1.8} aria-hidden="true" />
              </span>
              <h2 className="text-base font-semibold tracking-tight text-foreground">
                Alex · Gia sư AI
              </h2>
            </div>
            {closeButton}
          </div>

          <TabsList aria-label="Chế độ Alex · Gia sư AI" className="w-full">
            <TabsTrigger value="chat" className="min-h-11 flex-1">
              Chat
            </TabsTrigger>
            <TabsTrigger value="feed" className="min-h-11 flex-1">
              {hasRealRecs ? `Gợi ý ${recList.length}` : 'Gợi ý'}
            </TabsTrigger>
            <TabsTrigger value="goals" className="min-h-11 flex-1">
              Mục tiêu
            </TabsTrigger>
          </TabsList>
        </div>

        <TabsContent
          value="chat"
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-0.5"
        >
          {dashboardCtx ? (
            <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3 shadow-none">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-foreground">Mục tiêu năng lực</span>
                  {dashboardCtx.weakestSkillLabel && (
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
                      Ưu tiên: {dashboardCtx.weakestSkillLabel}
                    </span>
                  )}
                </div>
                <Badge variant="info">{dashboardCtx.overallBadgeText}</Badge>
              </div>
              <ThresholdSparkChart
                values={dashboardCtx.thresholdPoints}
                targetRatio={dashboardCtx.targetRatio}
                targetLabel={dashboardCtx.targetLabel}
                summaryText={dashboardCtx.thresholdSummary}
                emptyText={dashboardCtx.thresholdEmptyText}
              />
              <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
                <div className="flex items-center gap-4 text-xs">
                  <div>
                    <span className="block text-muted-foreground">
                      {dashboardCtx.bestStatLabel}
                    </span>
                    <strong className="font-semibold text-foreground tabular-nums">
                      {dashboardCtx.bestStatValue}
                    </strong>
                  </div>
                  <div>
                    <span className="block text-muted-foreground">Thẻ đến hạn</span>
                    <strong className="font-semibold text-foreground tabular-nums">
                      {dueReviewCount} thẻ
                    </strong>
                  </div>
                </div>
                <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                  <Link to={'/student/nang-luc' + suffix}>Chi tiết</Link>
                </Button>
              </div>
            </div>
          ) : (
            (planTotal > 0 || dueReviewCount > 0 || dailyLimit !== null) && (
              <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                {planTotal > 0 && (
                  <Badge variant="outline">
                    {completedStages}/{planTotal} chặng
                  </Badge>
                )}
                {dueReviewCount > 0 && <Badge variant="info">{dueReviewCount} thẻ đến hạn</Badge>}
                {dailyLimit !== null && (
                  <Badge variant="secondary">
                    {dailyUsed}/{dailyLimit} lượt AI
                  </Badge>
                )}
              </div>
            )
          )}

          {dashboardCtx?.recsError && (
            <div className="flex shrink-0 flex-col items-start gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
              <Notice error>Không tải được gợi ý tự luyện AI. {dashboardCtx.recsError}</Notice>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11 rounded-full"
                onClick={dashboardCtx.onReloadRecs}
              >
                <IconRefresh data-icon="inline-start" stroke={1.75} aria-hidden="true" />
                <span>Tải lại gợi ý AI</span>
              </Button>
            </div>
          )}

          {!dashboardCtx?.recsError &&
            (hasActiveChat ? (
              <div
                data-testid="learner-coach-rec-compact"
                className="flex shrink-0 items-center justify-between gap-2 rounded-xl border border-border bg-[color:var(--learner-surface-card)] py-0 pr-1 pl-3"
              >
                <span className="min-w-0 truncate text-xs font-medium text-muted-foreground">
                  Gợi ý:{' '}
                  <span className="font-semibold text-foreground">
                    {activeRec ? activeRec.topic_title : 'Tự luyện theo mục tiêu'}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => setCoachTab('feed')}
                  className="inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full px-3 text-xs font-semibold text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Xem
                </button>
              </div>
            ) : (
              <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
                <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                    <IconTargetArrow size={15} stroke={1.75} aria-hidden="true" />
                    <span>Gợi ý tiếp theo</span>
                  </span>
                  {dailyLimit !== null && (
                    <span className="tabular-nums">
                      {dailyUsed}/{dailyLimit} lượt
                    </span>
                  )}
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {activeRec ? activeRec.topic_title : 'Tự luyện theo mục tiêu'}
                  </span>
                  <Badge variant="info">
                    {activeRec
                      ? (skillNames[activeRec.skill] ?? activeRec.skill)
                      : dueReviewCount > 0
                        ? `${dueReviewCount} thẻ`
                        : '4 kỹ năng'}
                  </Badge>
                </div>
                {activeRec?.rationale && (
                  <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                    {activeRec.rationale}
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <Button
                    variant={dashboardCtx ? 'default' : 'outline'}
                    size="sm"
                    className={cn(
                      'min-h-11 rounded-full',
                      !dashboardCtx && 'bg-[color:var(--secondary)]',
                    )}
                    asChild
                  >
                    <Link to={activeRec ? applyHref : practiceHref}>
                      {activeRec ? 'Áp dụng' : 'Tự luyện AI'}
                    </Link>
                  </Button>
                  {recList.length > 1 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="min-h-11 rounded-full"
                      onClick={() => setDismissedIndex((n) => n + 1)}
                    >
                      Để sau
                    </Button>
                  ) : (
                    <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                      <Link to={'/student/lo-trinh' + suffix}>Xem lộ trình</Link>
                    </Button>
                  )}
                </div>
              </div>
            ))}

          <LearnerCoachThreadFeed coachChat={coachChat} profileHref={'/student/ho-so' + suffix} />

          <div className="flex shrink-0 flex-col gap-1 border-t border-border pt-2">
            {contextualPrompts.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={coachChat.asking}
                onClick={() => void handleAskCoach(item.query)}
                className="inline-flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 text-left text-xs font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
              >
                <IconArrowRight size={14} stroke={1.75} className="shrink-0" aria-hidden="true" />
                <span className="truncate">{item.label}</span>
              </button>
            ))}
          </div>

          {asideCtx?.openTour && (
            <div className="flex shrink-0 justify-start pt-0.5">
              <LearnerTourTriggerButton onOpenTour={asideCtx.openTour} />
            </div>
          )}
        </TabsContent>

        <TabsContent
          value="feed"
          className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pt-0.5"
        >
          {recList.length > 0 ? (
            recList.slice(0, 5).map((item, idx) => {
              const skLabel = skillNames[item.skill] ?? item.skill;
              return (
                <div
                  key={item.topic_title + idx}
                  className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <strong className="text-xs font-semibold text-foreground">
                      {item.topic_title}
                    </strong>
                    <Badge variant="outline">{skLabel}</Badge>
                  </div>
                  <p className="line-clamp-2 text-xs text-muted-foreground">{item.rationale}</p>
                  <div>
                    <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                      <Link
                        to={
                          practiceHref +
                          (practiceHref.includes('?') ? '&' : '?') +
                          'ky-nang=' +
                          encodeURIComponent(item.skill)
                        }
                      >
                        Mở {skLabel}
                      </Link>
                    </Button>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="shrink-0 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3 text-xs text-muted-foreground">
              Chưa có gợi ý mới; mở Tự luyện AI để tạo bài luyện theo kỹ năng.
            </div>
          )}

          {dueReviewCount > 0 && (
            <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  {dueReviewCount} thẻ FSRS đến hạn
                </span>
                <Badge variant="info">FSRS</Badge>
              </div>
              <div>
                <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                  <Link to={reviewHref}>Mở Sổ từ</Link>
                </Button>
              </div>
            </div>
          )}

          {planTotal > 0 && (
            <div className="flex shrink-0 flex-col gap-2 rounded-2xl border border-border bg-[color:var(--learner-surface-card)] p-3">
              <div className="flex items-start justify-between gap-2">
                <strong className="text-xs font-semibold text-foreground">
                  Tiến độ năng lực {completedStages}/{planTotal} mục tiêu
                </strong>
                <Badge variant="outline">{currentRatio}%</Badge>
              </div>
              <div>
                <Button variant="outline" size="sm" className="min-h-11 rounded-full" asChild>
                  <Link to={'/student/lo-trinh' + suffix}>Xem lộ trình</Link>
                </Button>
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent
          value="goals"
          className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pt-0.5"
        >
          {plan ? (
            <>
              <div className="shrink-0 rounded-2xl border border-border bg-card p-3">
                <span className="text-xs font-medium text-muted-foreground">Mục tiêu chính</span>
                <p className="mt-1 text-sm font-semibold text-foreground">{plan.goal}</p>
              </div>
              <div className="flex shrink-0 flex-col divide-y divide-border/70 rounded-2xl border border-border bg-card px-3">
                {plan.items.slice(0, 4).map((item) => (
                  <div key={item.id} className="flex items-start justify-between gap-2 py-2.5">
                    <div className="min-w-0 flex-1">
                      <Badge variant="outline" className="mb-1">
                        {skillNames[item.skill]}
                      </Badge>
                      <p className="text-xs font-medium text-foreground">{item.objective}</p>
                    </div>
                    {item.target_score != null && scale && (
                      <span className="shrink-0 text-xs font-semibold text-muted-foreground tabular-nums">
                        {formatScoreWithUnit(item.target_score, scale)}
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <Button variant="outline" className="min-h-11 w-full shrink-0 rounded-full" asChild>
                <Link to={'/student/lo-trinh' + suffix}>Mở lộ trình đầy đủ</Link>
              </Button>
            </>
          ) : (
            <Empty>Chưa có lộ trình.</Empty>
          )}
        </TabsContent>
      </Tabs>

      <LearnerCoachComposer
        inputId="learner-fleet-coach-input"
        value={draft}
        onChange={setDraft}
        onSubmitQuery={handleAskCoach}
        convoBaseHref={convoBaseHref}
        busy={coachChat.asking}
        visible={asideCtx?.aiOpen ?? true}
      />
    </div>
  );
}
